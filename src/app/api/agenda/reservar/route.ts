import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { CAMPANA_SMS_CITA_AGENDADA, textoSmsCitaAgendada } from "@/lib/agendaWeb";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import { esTamano, reservarSinPago, servicioParaAgendar } from "@/lib/dataAccess/agendaWeb";
import { isValidPatente, MENSAJE_PAGO_NON_GRATO, normPlate } from "@/lib/helpers";
import { telefonoDeCompra } from "@/lib/pagos/telefonoCompra";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { enviarSms } from "@/lib/sms/enviar";

export const runtime = "nodejs";

// Agendar un servicio adicional desde /servicios/[id] sin pagar (decisión del
// usuario, 18-dic-2026): la cita queda en la Agenda del mesón y se cobra en el
// local. Pública; la protegen el límite por IP, el tope de horas futuras por
// patente y por celular (MAX_RESERVAS_WEB_POR_PATENTE) y el tope diario
// (MAX_RESERVAS_WEB_POR_DIA).
export async function POST(request: NextRequest) {
  try {
    if (await rateLimited(`agenda-reservar:${clienteIp(request)}`, 6, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un rato o escríbenos por WhatsApp." }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const patente = normPlate(typeof body?.patente === "string" ? body.patente : "");
    const nombre = (typeof body?.nombre === "string" ? body.nombre : "").trim().slice(0, 80);
    const { servicioId, tamano, fecha, hora } = body ?? {};

    if (!isValidPatente(patente)) return NextResponse.json({ error: "Patente inválida. Ej: AB1234 o ABCD12." }, { status: 400 });
    if (nombre.length < 2) return NextResponse.json({ error: "Ingresa tu nombre" }, { status: 400 });
    if (!esTamano(tamano) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? "") || !/^\d{2}:\d{2}$/.test(hora ?? "")) {
      return NextResponse.json({ error: "Elige el tamaño de tu auto, el día y la hora" }, { status: 400 });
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
    const servicio = await servicioParaAgendar(db, typeof servicioId === "string" ? servicioId : "", tamano);
    if (!servicio) return NextResponse.json({ error: "Servicio no disponible" }, { status: 400 });

    const r = await reservarSinPago(db, {
      servicioId: servicio.id,
      tamano: servicio.eligeTamano ? tamano : null,
      fecha,
      hora,
      duracion: servicio.duracion,
      patente,
      nombre,
      telefono,
    });
    if (!r.ok) {
      const error = {
        ocupada: "Esa hora se acaba de ocupar. Elige otra.",
        tope: "Ya tienes horas agendadas con esta patente o este celular. Para cambiarlas o agregar otra, escríbenos por WhatsApp.",
        tope_diario: "Hoy no podemos tomar más horas por la web. Escríbenos por WhatsApp y te agendamos.",
      }[r.motivo];
      return NextResponse.json({ error }, { status: 409 });
    }

    // La cita ya quedó: si el SMS falla no se le dice al cliente que falló la reserva.
    const sms = await enviarSms({
      telefono,
      texto: textoSmsCitaAgendada({ nombre, servicio: servicio.nombre, fechaHora: r.fechaHora }),
      campana: CAMPANA_SMS_CITA_AGENDADA,
      clienteId: r.clienteId ?? undefined,
      enviadoPor: "Web",
    }).catch((e) => ({ ok: false, error: String(e) }));
    if (!sms.ok) console.error("No salió el SMS de cita agendada", r.citaId, sms.error);

    return NextResponse.json({ ok: true, citaId: r.citaId, precio: servicio.precio });
  } catch (error) {
    console.error("Error en /api/agenda/reservar", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
