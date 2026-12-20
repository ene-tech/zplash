import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { citas, citaServicios, clientes, pagosWebpay, pagosWebpayItems, ventas } from "@/db/schema";
import { DESCUENTO_PAGO_ONLINE, diaYHoraDeCita } from "@/lib/agendaWeb";
import { limpiarNombre } from "@/lib/sorteo/datosCompletos";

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
      notas: cita.notas?.replace(" sin pago", "").replace("se cobra en el local", "PAGADA en la web") ?? null,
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
  const pago = fila.pago === "aprobada" && !fila.ventaId ? "iniciada" : fila.pago;
  if (fila.estadoCita !== "cancelada") return { ...diaYHoraDeCita(fila.fechaHora), pago };
  return pago === "aprobada" ? { ...diaYHoraDeCita(fila.fechaHora), pago: "hora_cancelada" } : null;
}
