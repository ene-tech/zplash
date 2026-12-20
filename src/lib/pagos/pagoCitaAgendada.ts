import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { citas, citaServicios, clientes, pagosWebpay, pagosWebpayItems, ventas } from "@/db/schema";
import { avisoPagoWeb, esEstadoFinal, notasDeHoraPagada, pagosWebPorCita, ventasPorCita } from "@/lib/agenda";
import { DESCUENTO_PAGO_ONLINE, diaYHoraDeCita, enSantiago, PREFIJO_CITA_SIN_PAGO } from "@/lib/agendaWeb";
import { citaFromRow } from "@/lib/dataAccess/agenda";
import { ventaFromRow } from "@/lib/dataAccess/ventas";
import { PREFIJO_VENTA_REEMBOLSO } from "@/lib/helpers";
import { limpiarNombre } from "@/lib/sorteo/datosCompletos";
import type { Cita, Venta } from "@/types";

// Pago online opcional de una hora que ya está agendada (pedido del dueño,
// 19-dic-2026). La cita existe antes del pago y sigue en pie si el pago falla.

/** Tipo del ítem en pagos_webpay_items. Su `servicioId` lleva el id de la cita. */
export const TIPO_PAGO_CITA = "cita";

/**
 * Deja la cita ligada a la venta recién cobrada, igual que las que registra el
 * mesón (venta.citaId), para que el local la vea pagada y no la cobre de nuevo.
 * Va en el mismo savepoint que la venta (ver aplicarRetornoWebpay).
 */
export async function ligarPagoACita(db: DbOrTx, citaId: string, ventaId: string, monto: number): Promise<void> {
  const [cita] = await db.select().from(citas).where(eq(citas.id, citaId)).for("update").limit(1);
  if (!cita) {
    // El mesón la borró mientras pagaba: la venta queda igual, la plata entró.
    console.error("Pago web de una cita que ya no existe", citaId, ventaId);
    return;
  }
  const [otroPago] = await db
    .select({ id: ventas.id })
    .from(ventas)
    .where(and(eq(ventas.citaId, citaId), ne(ventas.id, ventaId)))
    .limit(1);
  const aviso = otroPago ? " ⚠ PAGADA DOS VECES: devolver uno de los pagos." : cita.estado === "cancelada" ? " ⚠ La hora estaba cancelada: coordinar o devolver." : "";
  if (aviso) console.error("Pago web de una cita que hay que revisar", citaId, ventaId, aviso);

  const servicios = await db.select({ id: citaServicios.id }).from(citaServicios).where(eq(citaServicios.citaId, citaId));
  const { dia, hora } = diaYHoraDeCita(cita.fechaHora);
  await db
    .update(ventas)
    .set({
      citaId,
      cantidadItems: servicios.length || 1,
      estadoPago: "pagado",
      montoCobrado: monto,
      nombre: cita.nombre,
      notas: `Pagada en la web con ${DESCUENTO_PAGO_ONLINE}% de descuento. Hora: ${dia} a las ${hora}.${aviso}`,
    })
    .where(eq(ventas.id, ventaId));

  const [ficha] = await db.select({ id: clientes.id, nombre: clientes.nombre }).from(clientes).where(eq(clientes.patente, cita.patente)).limit(1);
  await db
    .update(citas)
    .set({
      clienteId: cita.clienteId ?? ficha?.id ?? null,
      notas: notasDeHoraPagada(cita.notas),
    })
    .where(eq(citas.id, citaId));
  // La ficha que nació en este pago se llama "Cliente Web": se le pone el
  // nombre que dio al agendar. Si la patente ya tenía ficha (la cita viene
  // ligada) no se toca: la reserva es pública y la patente puede ser de otro.
  const nombre = limpiarNombre(cita.nombre);
  if (!cita.clienteId && nombre && ficha?.nombre === "Cliente Web") {
    await db.update(clientes).set({ nombre }).where(eq(clientes.id, ficha.id));
  }
}

/**
 * Día y hora de la cita que se intentó pagar con esta orden, y en qué quedó el
 * pago, para /pagar/resultado. `pago` es el estado de pagos_webpay, salvo dos:
 * - cobrado pero sin venta (no se pudo aplicar, o el monto no calzó) sigue
 *   "iniciada": no se le puede decir que su hora quedó pagada;
 * - cobrado con la hora ya cancelada es "hora_cancelada".
 * null = la orden no es de una cita, o la hora se canceló y no se pagó.
 */
export async function citaDeOrden(buyOrder: string): Promise<{ dia: string; hora: string; pago: string } | null> {
  const [fila] = await getDb()
    .select({ fechaHora: citas.fechaHora, estadoCita: citas.estado, pago: pagosWebpay.estado, ventaId: pagosWebpayItems.ventaId })
    .from(pagosWebpayItems)
    .innerJoin(pagosWebpay, eq(pagosWebpay.buyOrder, pagosWebpayItems.buyOrder))
    .innerJoin(citas, eq(citas.id, pagosWebpayItems.servicioId))
    .where(and(eq(pagosWebpayItems.buyOrder, buyOrder), eq(pagosWebpayItems.tipo, TIPO_PAGO_CITA)))
    .limit(1);
  if (!fila) return null;
  const cuando = diaYHoraDeCita(fila.fechaHora);
  // "aprobada" = Transbank cobró, hayamos podido grabar la venta o no.
  if (fila.estadoCita === "cancelada") return fila.pago === "aprobada" ? { ...cuando, pago: "hora_cancelada" } : null;
  return { ...cuando, pago: fila.pago === "aprobada" && !fila.ventaId ? "iniciada" : fila.pago };
}

/** Ventas de estas citas, junto con sus devoluciones (que no llevan la cita:
 * se hallan por el id de la venta que anulan). */
async function ventasDeCitas(citaIds: string[]): Promise<Venta[]> {
  if (!citaIds.length) return [];
  const db = getDb();
  const filas = await db.select().from(ventas).where(inArray(ventas.citaId, citaIds));
  if (!filas.length) return [];
  const devoluciones = await db.select().from(ventas).where(inArray(ventas.id, filas.map((v) => PREFIJO_VENTA_REEMBOLSO + v.id)));
  return [...filas, ...devoluciones].map(ventaFromRow);
}

/** ¿Esta hora ya tiene una venta, de la web o del mesón? */
export async function citaYaCobrada(citaId: string): Promise<boolean> {
  return ventasPorCita(await ventasDeCitas([citaId])).has(citaId);
}

/**
 * Horas que una patente agendó en la web, para el formulario donde el mesón
 * cobra los servicios (ver AvisoHorasWeb). Se leen de la base y no del panel,
 * que carga sus datos al entrar y no ve lo que se agendó o pagó después.
 * - `pagadas`: para que no las cobre de nuevo. También salen las canceladas y
 *   las que no vino, porque la plata sigue acá.
 * - `porCobrar`: las que se agendaron sin pagar, para cobrarlas sobre la misma
 *   cita. De una que nadie recibió, solo si es de hoy en adelante.
 */
export async function horasWebDePatente(patente: string): Promise<{
  pagadas: { id: string; dia: string; hora: string; texto: string; servicio: string; notas: string | null }[];
  porCobrar: Cita[];
}> {
  const db = getDb();
  const filas = await db
    .select()
    .from(citas)
    .where(and(eq(citas.patente, patente), ne(citas.estado, "retirado")))
    .orderBy(citas.fechaHora);
  const deLasCitas = await ventasDeCitas(filas.map((c) => c.id));

  const pagosWeb = pagosWebPorCita(deLasCitas);
  const pagadas = filas.flatMap((c) => {
    const deLaCita = pagosWeb.get(c.id) ?? [];
    const aviso = avisoPagoWeb(c.estado as Cita["estado"], deLaCita);
    if (!aviso) return [];
    // El tipo de la venta es el servicio con su adicional: sin él no se sabe si
    // la Ducha Grafitada va pagada o hay que cobrarla.
    const servicio = deLaCita[0].tipo.replace(/ \(Web\)$/, "");
    return [{ id: c.id, ...diaYHoraDeCita(c.fechaHora), texto: aviso.texto, servicio, notas: notasDeHoraPagada(c.notas) }];
  });

  const cobradas = ventasPorCita(deLasCitas);
  const hoy = enSantiago(new Date()).fecha;
  const sinCobrar = filas.filter(
    (c) =>
      c.id.startsWith(PREFIJO_CITA_SIN_PAGO) &&
      !esEstadoFinal(c.estado as Cita["estado"]) &&
      !cobradas.has(c.id) &&
      (c.estado !== "agendado" || enSantiago(c.fechaHora).fecha >= hoy)
  );
  const servicios = sinCobrar.length
    ? await db.select().from(citaServicios).where(inArray(citaServicios.citaId, sinCobrar.map((c) => c.id)))
    : [];
  const porCobrar = sinCobrar.map((c) => citaFromRow(c, servicios.filter((s) => s.citaId === c.id).map((s) => s.servicioId)));
  return { pagadas, porCobrar };
}
