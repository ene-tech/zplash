import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { citas, citaServicios, clientes, pagosWebpay, pagosWebpayItems, ventas } from "@/db/schema";
import { avisoPagoWeb, esEstadoFinal, notasDeHoraPagada, puedeIngresarTunelDetailing, ventasPorCita } from "@/lib/agenda";
import { DESCUENTO_PAGO_ONLINE, diaYHoraDeCita, enSantiago, PREFIJO_CITA_SIN_PAGO, sumarDiasYMD } from "@/lib/agendaWeb";
import { citaFromRow } from "@/lib/dataAccess/agenda";
import { ventaFromRow } from "@/lib/dataAccess/ventas";
import { PREFIJO_VENTA_REEMBOLSO } from "@/lib/helpers";
import { webpayTransaction } from "@/lib/transbank";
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
 * Si esta hora se pagó online: cobrada, o cobrada en Transbank y todavía sin
 * registrar (el cliente cerró antes de volver; lo resuelve
 * /api/pagos/webpay/conciliar).
 */
export async function citaPagadaOnline(db: DbOrTx, citaId: string): Promise<boolean> {
  const pagos = await db
    .select({ estado: pagosWebpay.estado, token: pagosWebpay.token })
    .from(pagosWebpay)
    .where(and(eq(pagosWebpay.tipo, TIPO_PAGO_CITA), eq(pagosWebpay.servicioId, citaId), inArray(pagosWebpay.estado, ["aprobada", "iniciada"])));
  if (pagos.some((p) => p.estado === "aprobada")) return true;
  for (const { token } of pagos) {
    const enTransbank = token ? await webpayTransaction().status(token).catch(() => null) : null;
    if (enTransbank?.status === "AUTHORIZED") return true;
  }
  return false;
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

/** Un auto recibido hace más de estos días ya se fue, aunque nadie haya marcado
 * su hora como retirada. */
const DIAS_EN_EL_LOCAL = 7;

/**
 * Horas que una patente agendó en la web, para el formulario donde el mesón
 * cobra los servicios (ver AvisoHorasWeb). Se leen de la base y no del panel,
 * que carga sus datos al entrar y no ve lo que se agendó o pagó después.
 * - `pagadas`: para que no las cobre de nuevo. Las pagadas en la web salen
 *   también canceladas o sin asistir, porque la plata sigue acá. Las que cobró
 *   el mesón (quizás en otro equipo), solo mientras siguen en curso; con
 *   `faltaSaldo` si quedaron con abono.
 * - `porCobrar`: las que se agendaron sin pagar y siguen en curso, para
 *   cobrarlas sobre la misma cita.
 */
export async function horasWebDePatente(
  patente: string
): Promise<{ pagadas: { cita: Cita; texto: string; faltaSaldo: boolean }[]; porCobrar: Cita[] }> {
  const db = getDb();
  const hoy = enSantiago(new Date()).fecha;
  const diaDe = (c: { fechaHora: string }) => enSantiago(c.fechaHora).fecha;
  const filas = (
    await db
      .select()
      .from(citas)
      .where(and(eq(citas.patente, patente), ne(citas.estado, "retirado")))
      .orderBy(citas.fechaHora)
  ).filter((c) => !puedeIngresarTunelDetailing(c.estado as Cita["estado"]) || diaDe(c) >= sumarDiasYMD(hoy, -DIAS_EN_EL_LOCAL));
  if (!filas.length) return { pagadas: [], porCobrar: [] };

  const ids = filas.map((c) => c.id);
  // Con orden fijo: el formulario compara esta respuesta con la anterior.
  const servicios = await db.select().from(citaServicios).where(inArray(citaServicios.citaId, ids)).orderBy(citaServicios.id);
  const horas = filas.map((c) => citaFromRow(c, servicios.filter((s) => s.citaId === c.id).map((s) => s.servicioId)));
  const cobradas = ventasPorCita(await ventasDeCitas(ids));

  /** Agendada en la web, y por venir o con el auto en el local. */
  const enCurso = (c: Cita) =>
    c.id.startsWith(PREFIJO_CITA_SIN_PAGO) && !esEstadoFinal(c.estado) && (c.estado !== "agendado" || diaDe(c) >= hoy);

  return {
    pagadas: horas.flatMap((cita) => {
      const suyas = cobradas.get(cita.id);
      const aviso = avisoPagoWeb(cita.estado, suyas);
      if (aviso) return [{ cita, texto: aviso.texto, faltaSaldo: false }];
      if (!suyas || !enCurso(cita)) return [];
      const faltaSaldo = suyas.some((v) => v.estadoPago !== "pagado");
      return [{ cita, texto: faltaSaldo ? "Registrada en el local, falta el saldo" : "Ya se cobró en el local", faltaSaldo }];
    }),
    porCobrar: horas.filter((c) => enCurso(c) && !cobradas.has(c.id)),
  };
}
