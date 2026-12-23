import { NextResponse } from "next/server";
import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { citaServicios, citas, clientes, cupones, ingresos, precios, servicios, suscripcionesOneclick, ventas } from "@/db/schema";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { aceptoPoliticas, getClientesByIds } from "@/lib/dataAccess/clientes";
import { getConfig } from "@/lib/dataAccess/config";
import { cuponFromRow, cuponesDeLaCuentaWhere } from "@/lib/dataAccess/cupones";
import { preciosFromRows } from "@/lib/dataAccess/precios";
import {
  ESTADOS_TARJETA_VIVA,
  PREFIJO_VALE_TIENDA,
  beneficioCupon,
  calcularOfertasPlan,
  correoDeCuenta,
  esCuponSoloLavado,
  esCuponSoloX3,
  estadoCupon,
  estadoNivel,
  inicioProximoPeriodoPlan,
  ofertaConCupon,
  pasesIncluidos,
  patentesDeDescuento,
  planVigente,
  restriccionDeUso,
  visitasPeriodoPlan,
  type OfertaPlan,
} from "@/lib/helpers";
import { esRegaloFidelidad, tarjetaFidelidad } from "@/lib/helpers/fidelidad";
import { ingresoFromRow } from "@/lib/dataAccess/ingresos";
import { pasadasDeLaCuenta } from "@/lib/helpers/ingresos";
import { buscarCuponesDescuentoPlan, yaTieneTicketReactivacion } from "@/lib/pagos";
import { ventaFromRow } from "@/lib/dataAccess/ventas";
import { loteReferido, premioAcumulado, referidosDePatente } from "@/lib/referidos";
import { emitirRegalosFidelidad } from "@/lib/regaloFidelidad";
import { enviosDeLaCuenta } from "@/lib/enviosTickets";
import { LOTE_LAVADO_ADICIONAL, ofertaLavadoAdicional } from "@/lib/helpers/lavadoAdicional";
import { esTicketGestionable, loteIdDeTicket } from "@/lib/ticketsGestion";
import type { Cupon } from "@/types";

export const runtime = "nodejs";

const LIMITE_COMPRAS = 20;
const LIMITE_PASADAS = 30;

// Tickets ("vale") y cupones de descuento atados a la cuenta por correo: los de
// un Pack Empresa comprado por web y los que el cliente sumó a mano en "Mis
// tickets y cupones" (ver /agregar-cupon). Se sirven desde acá y no desde el
// /api/empresa/tickets público justamente para poder mostrar el beneficio: ese
// endpoint se consulta por RUT/email sin sesión y a propósito no expone `valor`.
//
// También los tickets de la Promo 2 Lavados de alguna patente de la cuenta:
// comprados con Boleta no traen correo (ver retorno de Webpay) y los del mesón
// solo si la ficha lo tenía — igual son de este cliente, van atados a su auto.
// Solo ese lote a propósito: un Pack de Tickets con flota también autoriza
// patentes, pero esos tickets son de la empresa que los compró (se ven por su
// correo/RUT), no de cada chofer.
//
// Las patentes se resuelven en el mismo SQL desde los ids de la sesión, para
// no tener que esperar a getClientesByIds antes de lanzar esta consulta (las
// tres del GET siguen saliendo en paralelo).
async function cuponesDeLaCuenta(email: string, clienteIds: string[]) {
  const filas = await getDb()
    .select()
    .from(cupones)
    .where(and(cuponesDeLaCuentaWhere(email, clienteIds), eq(cupones.ocultoEnCuenta, false)))
    .orderBy(desc(cupones.creadoEn));
  const emailSesion = email.trim().toLowerCase();
  return filas.map(cuponFromRow).map((c) => {
    const estado = estadoCupon(c).label;
    // Abierto = lo canjea cualquier patente tipeando el código en el mesón (ver
    // resolverDescuento y patenteAutorizadaParaCupon): el cliente lo usa en
    // otro auto suyo o se lo regala a alguien por WhatsApp.
    const abierto = c.tipo === "descuento" ? !patentesDeDescuento(c).length : !c.patentesAutorizadas?.length;
    return {
      codigo: c.codigo,
      nombreLote: c.nombreLote,
      numeroLote: c.numeroLote,
      totalLote: c.totalLote,
      estado,
      beneficio: beneficioCupon(c),
      // patenteUso solo existe una vez canjeado; hasta entonces se muestra la
      // patente a la que quedó atado el descuento (null = lo puede usar cualquiera).
      patente: c.patenteUso || c.patenteAsignada || null,
      fechaUso: c.fechaUso || null,
      fechaCaducidad: c.fechaCaducidad,
      patentesAutorizadas: c.patentesAutorizadas || [],
      // Solo un Pack de Tickets web cuyo dueño es este correo (no un ticket de
      // flota que se ve por patente) se gestiona desde acá: ver /regla-patentes.
      loteId:
        esTicketGestionable(c) && (c.email || "").trim().toLowerCase() === emailSesion ? loteIdDeTicket(c.id) : null,
      tipo: c.tipo,
      regaloFidelidad: esRegaloFidelidad(c),
      // Se anuncia en Inicio de la app (ver beneficiosDeLaCuenta): hoy se puede
      // usar y, si es descuento, es del lavado y vale en el local. Los del plan
      // y los solo web ya salen por patente en `descuentos`.
      anunciable:
        !restriccionDeUso(c) &&
        (c.tipo !== "descuento" || (c.canal !== "web" && !c.soloClientesNuevos && !c.unUsoPorPatente && !esCuponSoloX3(c) && !c.nombreLote.startsWith(PREFIJO_VALE_TIENDA))),
      abierto,
      // Uno "solo web" no se comparte: la web no pide código, así que quien lo
      // reciba no tendría dónde usarlo. Tampoco uno con condiciones que el mesón
      // exige (días, fecha de inicio, clientes nuevos) y el mensaje no dice.
      compartible:
        abierto && estado === "Disponible" && c.canal !== "web" && !c.validoDesde && !c.diasSemana?.length && !c.soloClientesNuevos,
    };
  });
}

export async function GET() {
  const sesion = await leerSesionCliente();
  if (!sesion) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }

  // politicasAceptadas va por email y no por patente, así que también hay que
  // devolverlo en el early return de abajo: una cuenta sin vehículos igual
  // tiene que poder aceptar las políticas.
  const correo = correoDeCuenta(sesion.email);
  const [clientesEncontrados, politicasOk, cuponesCuenta, fichasCorreo, envios] = await Promise.all([
    getClientesByIds(sesion.clienteIds),
    aceptoPoliticas(sesion.email),
    cuponesDeLaCuenta(sesion.email, sesion.clienteIds),
    correo ? getDb().select({ id: clientes.id }).from(clientes).where(sql`lower(trim(${clientes.email})) = ${correo}`) : [],
    // Lo que la cuenta mandó con "Regalar / asignar". Si falla (la tabla aún no
    // existe, por ejemplo) Mi Cuenta sigue andando sin la lista.
    enviosDeLaCuenta(sesion.email).catch((error) => {
      console.error("Error leyendo envíos de tickets", error);
      return [];
    }),
  ]);
  const patentes = clientesEncontrados.map((c) => c.patente);
  if (!patentes.length) {
    return NextResponse.json({
      tarjetas: [],
      detailing: [],
      compras: [],
      pasadas: [],
      renovacionesLegacy: [],
      ofertas: {},
      lavados: {},
      // Una cuenta sin vehículos igual puede tener tickets: el comprador de un
      // Pack Empresa no necesita tener patentes propias en ZPlash.
      cupones: cuponesCuenta,
      envios,
      descuentos: {},
      politicasAceptadas: politicasOk,
    });
  }

  const db = getDb();

  // Los rewards suman todas las fichas del correo, igual que el regalo (ver
  // emitirRegalosFidelidad) y el mesón (fichasDeLaCuenta). La sesión solo trae
  // las que había al entrar: le falta el auto registrado después en el mesón y
  // la ficha sin auto de la tienda.
  const idsCuenta = [...new Set([...sesion.clienteIds, ...fichasCorreo.map((f) => f.id)])];

  const [comprasRows, citasRows, tarjetasRows, ventasClienteRows, ingresosClienteRows, config, preciosRows, cuponesReferidosRows] = await Promise.all([
    db
      .select({ fecha: ventas.fecha, tipo: ventas.tipo, plan: ventas.plan, monto: ventas.precio, patente: ventas.patente })
      .from(ventas)
      .where(or(inArray(ventas.patente, patentes), inArray(ventas.clienteId, sesion.clienteIds)))
      .orderBy(desc(ventas.fecha))
      .limit(LIMITE_COMPRAS),
    db
      .select({ id: citas.id, patente: citas.patente, fechaHora: citas.fechaHora, estado: citas.estado })
      .from(citas)
      .where(or(inArray(citas.patente, patentes), inArray(citas.clienteId, sesion.clienteIds)))
      .orderBy(desc(citas.fechaHora)),
    // Solo tarjetas realmente registradas: "pendiente"/"pendiente_solo_tarjeta"
    // son intentos de inscripción a medio camino y "cancelada" es un intento
    // fallido — mostrarlas acá confunde al cliente (parece que su patente/plan
    // quedó cancelado, no que una inscripción de tarjeta falló).
    db
      .select()
      .from(suscripcionesOneclick)
      .where(and(inArray(suscripcionesOneclick.patente, patentes), inArray(suscripcionesOneclick.estado, ESTADOS_TARJETA_VIVA))),
    // A diferencia de comprasRows (recortado a LIMITE_COMPRAS y solo para
    // mostrar el historial), estas dos van completas y por clienteId — las
    // usa calcularOfertasPlan más abajo para las promociones de plan (ver
    // @/lib/helpers/ofertasPlan), ficha por ficha, y los rewards, sumadas.
    db.select().from(ventas).where(inArray(ventas.clienteId, idsCuenta)),
    db.select().from(ingresos).where(inArray(ingresos.clienteId, idsCuenta)),
    getConfig(),
    db.select().from(precios),
    // Programa de referidos por patente: sus premios (para el saldo acumulado)
    // y los cupones de los amigos que llegaron con su link (ver @/lib/referidos).
    db
      .select({
        nombreLote: cupones.nombreLote,
        valor: cupones.valor,
        usado: cupones.usado,
        fechaCaducidad: cupones.fechaCaducidad,
        patenteAsignada: cupones.patenteAsignada,
      })
      .from(cupones)
      .where(
        or(
          and(like(cupones.nombreLote, "Premio referido - %"), inArray(cupones.patenteAsignada, patentes)),
          inArray(cupones.nombreLote, patentes.map(loteReferido))
        )
      ),
  ]);

  // Cupón de descuento vigente por patente — el MISMO lookup que usan los dos
  // caminos que cobran un plan (ver buscarCuponDescuentoPlan): las tarjetas de
  // plan de Mi Cuenta anuncian el precio y disparan el cobro con ese mismo
  // número, así que tienen que mostrarlo ya rebajado.
  // `cuponesX3PorPatente`: el que rebaja el primer cobro del Plan X3, que
  // puede ser el descuento del primer mes del X3, que no rebaja nada más (ver
  // esCuponSoloX3). `cuponesLavadoPorPatente`: el que rebaja el lavado único,
  // que puede ser uno solo para el lavado (rellamado, ver esCuponSoloLavado).
  const cuponesPorPatente = new Map<string, Cupon>();
  const cuponesX3PorPatente = new Map<string, Cupon>();
  const cuponesLavadoPorPatente = new Map<string, Cupon>();
  for (const [patente, { general, planX3, lavado }] of await Promise.all(patentes.map(async (p) => [p, await buscarCuponesDescuentoPlan(p)] as const))) {
    if (general) cuponesPorPatente.set(patente, general);
    if (planX3) cuponesX3PorPatente.set(patente, planX3);
    if (lavado) cuponesLavadoPorPatente.set(patente, lavado);
  }

  const preciosMap = preciosFromRows(preciosRows);
  const ventasPorCliente = ventasClienteRows.map(ventaFromRow);
  const ingresosPorCliente = ingresosClienteRows.map(ingresoFromRow);
  const fidelidad = tarjetaFidelidad(ingresosPorCliente);
  // Respaldo: el regalo lo emite la pasada que llena la tarjeta (ver
  // insertIngresos). Si esa vez falló, o el correo llegó a la ficha (o se
  // corrigió) después de lavar, se emite o se trae acá.
  const regalosNuevos =
    fidelidad.completas > cuponesCuenta.filter((c) => c.regaloFidelidad).length
      ? await emitirRegalosFidelidad(sesion.clienteIds).catch((error) => {
          console.error("Error emitiendo regalos de fidelidad", error);
          return 0;
        })
      : 0;
  const cuponesAlDia = regalosNuevos ? await cuponesDeLaCuenta(sesion.email, sesion.clienteIds) : cuponesCuenta;
  const ofertas: Record<string, OfertaPlan> = {};
  // Por patente con oferta de plan vencido (reactivación o pagoVencido, que
  // son excluyentes): todavía le queda el lavado full túnel gratis de la promo
  // (una sola vez por cliente, ver otorgarTicketReactivacion). Lo emite el
  // cobro contra la tarjeta guardada (/api/cliente/mi-cuenta/cobrar-oferta) y
  // también el pago del plan vencido por Webpay (/api/pagos/webpay/retorno).
  const ticketsReactivacion: Record<string, boolean> = {};
  // Pasadas usadas en el ciclo vigente, solo para planes con tope (X5 —
  // pasesIncluidos devuelve null para el ilimitado viejo y para sin plan, y
  // planVigente cubre al que renovó anticipado y todavía le corre el mes sin
  // tope que ya tenía comprado).
  const lavados: Record<string, { usados: number; incluidos: number; reponeEl: string; adicional?: { precio: number; vence: string } }> = {};
  for (const c of clientesEncontrados) {
    const incluidos = pasesIncluidos(planVigente(c));
    if (incluidos !== null) {
      lavados[c.patente] = {
        usados: visitasPeriodoPlan(ingresosPorCliente, c),
        incluidos,
        reponeEl: inicioProximoPeriodoPlan(c).toISOString(),
        // Ya usó todos: puede comprar un lavado aparte (ver ofertaLavadoAdicional).
        // Si ya tiene uno sin usar, no se le ofrece otro.
        adicional: cuponesCuenta.some(
          (t) => t.nombreLote === LOTE_LAVADO_ADICIONAL && t.estado === "Disponible" && t.patentesAutorizadas.includes(c.patente)
        )
          ? undefined
          : (ofertaLavadoAdicional(c, ingresosPorCliente, preciosMap) ?? undefined),
      };
    }
    const oferta = calcularOfertasPlan(
      c,
      ventasPorCliente.filter((v) => v.clienteId === c.id),
      ingresosPorCliente.filter((i) => i.clienteId === c.id),
      config,
      preciosMap
    );
    if (Object.keys(oferta).length) ofertas[c.patente] = ofertaConCupon(oferta, cuponesPorPatente.get(c.patente), cuponesX3PorPatente.get(c.patente), cuponesLavadoPorPatente.get(c.patente));
    // Solo se pregunta por el ticket de la promo si hay algo que ofrecerle al
    // vencido: son las únicas dos tarjetas que lo anuncian, y es una consulta
    // más por patente (ver yaTieneTicketReactivacion).
    if (oferta.reactivacion || oferta.pagoVencido) {
      ticketsReactivacion[c.patente] = !(await yaTieneTicketReactivacion(c.patente, (c.email || sesion.email).trim().toLowerCase()));
    }
  }

  const citaIds = citasRows.map((c) => c.id);
  const serviciosPorCita = new Map<string, string[]>();
  if (citaIds.length) {
    const filas = await db
      .select({ citaId: citaServicios.citaId, nombre: servicios.nombre })
      .from(citaServicios)
      .innerJoin(servicios, eq(citaServicios.servicioId, servicios.id))
      .where(inArray(citaServicios.citaId, citaIds));
    for (const f of filas) {
      const lista = serviciosPorCita.get(f.citaId) ?? [];
      lista.push(f.nombre);
      serviciosPorCita.set(f.citaId, lista);
    }
  }

  return NextResponse.json({
    compras: comprasRows.map((v) => ({ fecha: v.fecha, tipo: v.plan || v.tipo, monto: v.monto, patente: v.patente })),
    // Cuándo pasó por el túnel y cómo (plan, ticket, lavado único): las mismas
    // pasadas de todas las fichas de la cuenta que ya se leen para los rewards.
    pasadas: pasadasDeLaCuenta(ingresosPorCliente, LIMITE_PASADAS),
    envios,
    detailing: citasRows.map((c) => ({
      id: c.id,
      patente: c.patente,
      // En ISO: el formato de Postgres no lo lee Safari, y el Inicio de la app se caería.
      fechaHora: new Date(c.fechaHora).toISOString(),
      estado: c.estado,
      servicios: serviciosPorCita.get(c.id) ?? [],
    })),
    tarjetas: tarjetasRows.map((t) => ({
      patente: t.patente,
      cardTipo: t.cardTipo,
      cardUltimosDigitos: t.cardUltimosDigitos,
      estado: t.estado,
      // Solo si hay un próximo cobro agendado la tarjeta está realmente
      // renovando algo automáticamente — inscribirla desde "Mis tarjetas" sin
      // un plan vigente la deja "activa" (guardada, lista para usarse) pero
      // sin ningún cobro programado, ver /inscripcion/retorno.
      proximoCobro: t.proximoCobro,
      // Guardada al comprar tickets: sirve para comprar de un toque, no renueva
      // el plan (ver suscripcionesOneclick.soloCompras).
      soloCompras: t.soloCompras,
      // De solo compras y guardada con otro correo: no se puede gastar desde
      // esta sesión (ver cobrarCompraOneclick), así que no se ofrece de un toque.
      ajena: t.soloCompras && t.email.trim().toLowerCase() !== sesion.email.trim().toLowerCase(),
    })),
    // Clientes con renovación automática detectada en pedidos de WooCommerce
    // Subscriptions (ver renovacionAutoWooDesde) que todavía no tienen una
    // suscripción Oneclick propia activa — si ya migraron a esta app no hace
    // falta mostrarles también la tarjeta del sistema anterior.
    renovacionesLegacy: clientesEncontrados
      .filter(
        (c) => c.renovacionAutoWooDesde && !tarjetasRows.some((t) => t.patente === c.patente && t.estado === "activa" && !t.soloCompras)
      )
      .map((c) => ({ patente: c.patente, desde: c.renovacionAutoWooDesde as string })),
    // Promociones por patente (renovación anticipada, reactivación, upgrade
    // a Promo 4 Lavados) — ver @/lib/helpers/ofertasPlan.
    ofertas,
    ticketsReactivacion,
    lavados,
    // Rewards de la app: por cuenta (correo), sumando todas sus patentes.
    rewards: {
      nivel: estadoNivel(ventasPorCliente),
      fidelidad,
      regaloDisponible: cuponesAlDia.some((c) => c.regaloFidelidad && c.estado === "Disponible"),
    },
    cupones: cuponesAlDia,
    // Cupón que se está aplicando a las tarjetas de plan de cada patente, para
    // que el cliente vea de dónde sale el precio más bajo y no parezca un error.
    // Si la patente solo tiene el descuento del primer mes del X3, se anuncia
    // ese (soloPlanX3), para que no se lea como un descuento del lavado. Si
    // solo tiene uno que es solo para el lavado (soloLavado), se anuncia ese,
    // para que no se lea como un descuento del plan.
    descuentos: Object.fromEntries(
      patentes.flatMap((p) => {
        const c = cuponesPorPatente.get(p) ?? cuponesX3PorPatente.get(p) ?? cuponesLavadoPorPatente.get(p);
        return c
          ? [[p, { codigo: c.codigo, beneficio: beneficioCupon(c), fechaCaducidad: c.fechaCaducidad, soloWeb: c.canal === "web", soloPlanX3: esCuponSoloX3(c), soloLavado: esCuponSoloLavado(c) }]]
          : [];
      })
    ),
    politicasAceptadas: politicasOk,
    // Lo que recibe el amigo y lo que gana quien invita (ver @/lib/referidos):
    // Configuración → Programa de referidos.
    descuentoReferido: config.descuentoReferidoValor,
    // Por patente: descuento ganado que todavía puede usar y amigos que invitó.
    referidos: Object.fromEntries(
      patentes.map((p) => [p, { acumulado: premioAcumulado(cuponesReferidosRows, p), ...referidosDePatente(cuponesReferidosRows, p) }])
    ),
  });
}
