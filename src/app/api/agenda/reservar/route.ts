import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { CAMPANA_SMS_CITA_AGENDADA, precioPagoOnline, textoSmsCitaAgendada } from "@/lib/agendaWeb";
import { emitirPagoCita } from "@/lib/agendaPagoToken";
import { CAMPANA_SMS_CODIGO_AGENDA, emitirCodigoAgenda, textoSmsCodigoAgenda, verificarCodigoAgenda } from "@/lib/agendaCodigoSms";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { origenValido } from "@/lib/csrf";
import { buscarClientePorPatente, getClientesByIds } from "@/lib/dataAccess/clientes";
import { conjuntoParaAgendar, esTamano, motivoNoReservable, reservarSinPago } from "@/lib/dataAccess/agendaWeb";
import { formatTelefono, isValidPatente, MENSAJE_PAGO_NON_GRATO, normPlate } from "@/lib/helpers";
import { telefonoDeCompra } from "@/lib/pagos/telefonoCompra";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { enviarSms } from "@/lib/sms/enviar";
import { tamanoDeModelo } from "@/lib/vehiculos";

export const runtime = "nodejs";

const MENSAJE_NO_RESERVABLE = {
  ocupada: "Esa hora se acaba de ocupar. Elige otra.",
  tope: "Ya tienes horas agendadas con esta patente o este celular. Para cambiarlas o agregar otra, escríbenos por WhatsApp.",
  tope_diario: "Hoy no podemos tomar más horas por la web. Escríbenos por WhatsApp y te agendamos.",
} as const;

/** Cliente que ya entró a su cuenta: reserva sin código por SMS (decisión del
 * usuario, 19-dic-2026), solo con un auto de esa cuenta y el celular que tiene
 * registrado. Con otro auto u otro celular se pide el código igual.
 * Ese celular no está verificado (se cambia libremente en "Mis datos"), así que
 * cada cuenta tiene pocos intentos al día sin código: después se le pide. */
async function confirmadoPorCuenta(request: NextRequest, patente: string, telefono: string): Promise<boolean> {
  if (!origenValido(request)) return false;
  const sesion = await leerSesionCliente();
  if (!sesion) return false;
  const fichas = await getClientesByIds(sesion.clienteIds);
  if (!fichas.some((f) => f.patente === patente) || !fichas.some((f) => formatTelefono(f.telefono) === telefono)) return false;
  return !(await rateLimited(`agenda-cuenta:${sesion.email.toLowerCase()}`, 3, 24 * 60 * 60 * 1000));
}

// Agendar un servicio adicional desde /servicios/[id] sin pagar (decisión del
// usuario, 18-dic-2026): la cita queda en la Agenda del mesón y se cobra en el
// local. Pública; la protegen el código por SMS (el celular tiene que ser de
// quien agenda, ver @/lib/agendaCodigoSms), el límite por IP, el tope de horas
// futuras por patente y por celular (MAX_RESERVAS_WEB_POR_PATENTE) y el tope
// diario (MAX_RESERVAS_WEB_POR_DIA).
//
// Dos pasos con el mismo cuerpo: sin `codigo` valida los datos y manda el SMS
// con el código (responde `{ codigoEnviado, comprobante }`); con `codigo` y
// `comprobante` lo verifica y recién ahí agenda. Quien ya entró a su cuenta
// agenda en el primer llamado (ver confirmadoPorCuenta).
export async function POST(request: NextRequest) {
  try {
    const ip = clienteIp(request);
    // Cada reserva son dos llamados, más algún código mal tipeado.
    if (await rateLimited(`agenda-reservar:${ip}`, 20, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un rato o escríbenos por WhatsApp." }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const patente = normPlate(typeof body?.patente === "string" ? body.patente : "");
    const nombre = (typeof body?.nombre === "string" ? body.nombre : "").trim().slice(0, 80);
    const { servicioId, adicionalId, tamano, marca, modelo, fecha, hora } = body ?? {};

    if (!isValidPatente(patente)) return NextResponse.json({ error: "Patente inválida. Ej: AB1234 o ABCD12." }, { status: 400 });
    if (nombre.length < 2) return NextResponse.json({ error: "Ingresa tu nombre" }, { status: 400 });
    if (!esTamano(tamano) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? "") || !/^\d{2}:\d{2}$/.test(hora ?? "")) {
      return NextResponse.json({ error: "Elige tu auto, el día y la hora" }, { status: 400 });
    }
    // Acá el celular es obligatorio siempre (con sesión también): a ese número
    // va la confirmación y el recordatorio.
    const { telefono, error: errorTelefono } = await telefonoDeCompra(body?.telefono, "");
    if (errorTelefono || !telefono) {
      return NextResponse.json({ error: errorTelefono ?? "Ingresa tu celular" }, { status: 400 });
    }
    if ((await buscarClientePorPatente(patente))?.nonGrato) {
      return NextResponse.json({ error: MENSAJE_PAGO_NON_GRATO }, { status: 403 });
    }

    const db = getDb();
    const servicio = await conjuntoParaAgendar(
      db,
      typeof servicioId === "string" ? servicioId : "",
      tamano,
      typeof adicionalId === "string" ? adicionalId : null
    );
    if (!servicio) return NextResponse.json({ error: "Servicio no disponible" }, { status: 400 });

    const codigo = typeof body?.codigo === "string" ? body.codigo.trim() : "";
    const comprobante = typeof body?.comprobante === "string" ? body.comprobante.slice(0, 500) : "";
    const reserva = { fecha, hora, duracion: servicio.duracion, patente, telefono };
    const porCuenta = !codigo && (await confirmadoPorCuenta(request, patente, telefono));
    if (!codigo && !porCuenta) {
      // Mandar códigos cuesta y llega a un celular que quizá no es de quien
      // pide: pocos por conexión y por celular. La conexión va primero para
      // que un pedido que ella rechaza no gaste el cupo del celular (que
      // puede ser de otra persona).
      if (await rateLimited(`agenda-codigo-ip:${ip}`, 6, 60 * 60 * 1000)) {
        return NextResponse.json({ error: "Pediste muchos códigos. Espera un rato o escríbenos por WhatsApp." }, { status: 429 });
      }
      // Sin SMS para una reserva que igual va a rebotar (tope u hora tomada).
      const motivo = await motivoNoReservable(db, reserva);
      if (motivo) return NextResponse.json({ error: MENSAJE_NO_RESERVABLE[motivo] }, { status: 409 });
      if (await rateLimited(`agenda-codigo:${telefono}`, 3, 60 * 60 * 1000)) {
        return NextResponse.json({ error: "Pediste muchos códigos. Espera un rato o escríbenos por WhatsApp." }, { status: 429 });
      }
      const emitido = emitirCodigoAgenda(telefono);
      const envio = await enviarSms({
        telefono,
        texto: textoSmsCodigoAgenda(emitido.codigo),
        campana: CAMPANA_SMS_CODIGO_AGENDA,
        enviadoPor: "Web",
      }).catch((e) => ({ ok: false, error: String(e) }));
      if (!envio.ok) {
        console.error("No salió el SMS con el código de la agenda", envio.error);
        // Sin SMS no hay cómo confirmar el celular (ej. LabsMobile sin saldo):
        // el WhatsApp del local sigue agendando.
        return NextResponse.json(
          { error: "No pudimos mandarte el SMS con el código. Intenta de nuevo en unos minutos o escríbenos por WhatsApp y te agendamos." },
          { status: 502 }
        );
      }
      return NextResponse.json({ codigoEnviado: true, comprobante: emitido.comprobante });
    }

    if (!porCuenta) {
      // 5 intentos por celular cada 15 minutos: con 6 dígitos no alcanza para adivinar.
      if (await rateLimited(`agenda-verificar:${telefono}`, 5, 15 * 60 * 1000)) {
        return NextResponse.json({ error: "Demasiados intentos con el código. Pide uno nuevo en unos minutos." }, { status: 429 });
      }
      const verificado = verificarCodigoAgenda(comprobante, telefono, codigo);
      if (verificado !== "ok") {
        return NextResponse.json(
          { error: verificado === "vencido" ? "El código venció. Pide uno nuevo." : "Código incorrecto. Revisa el SMS." },
          { status: 400 }
        );
      }
    }

    const r = await reservarSinPago(db, {
      ...reserva,
      servicioIds: servicio.servicioIds,
      tamano: servicio.eligeTamano ? tamano : null,
      // Solo un auto del catálogo que calce con el tamaño cotizado: es texto
      // público que queda en las notas de la cita.
      auto: servicio.eligeTamano && tamanoDeModelo(marca, modelo) === tamano ? `${marca} ${modelo}` : null,
      nombre,
    });
    if (!r.ok) return NextResponse.json({ error: MENSAJE_NO_RESERVABLE[r.motivo] }, { status: 409 });

    // La cita ya quedó: si el SMS falla no se le dice al cliente que falló la reserva.
    const sms = await enviarSms({
      telefono,
      texto: textoSmsCitaAgendada({ nombre, servicio: servicio.nombre, fechaHora: r.fechaHora }),
      campana: CAMPANA_SMS_CITA_AGENDADA,
      clienteId: r.clienteId ?? undefined,
      enviadoPor: "Web",
    }).catch((e) => ({ ok: false, error: String(e) }));
    if (!sms.ok) console.error("No salió el SMS de cita agendada", r.citaId, sms.error);

    // Por si quiere dejarla pagada al tiro (/api/pagos/webpay/crear-cita).
    const precioOnline = precioPagoOnline(servicio.precio);
    return NextResponse.json({
      ok: true,
      citaId: r.citaId,
      precio: servicio.precio,
      precioOnline,
      tokenPago: emitirPagoCita({ citaId: r.citaId, precio: precioOnline, servicio: servicio.nombre }),
    });
  } catch (error) {
    console.error("Error en /api/agenda/reservar", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
