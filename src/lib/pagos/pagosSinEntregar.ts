import "server-only";
import { and, eq, gte, inArray, isNull, lt, notExists, sql, type SQLWrapper } from "drizzle-orm";
import { getDb } from "@/db";
import { cobrosOneclick, comprasOneclick, pagosWebpay, pagosWebpayItems, suscripcionesOneclick, ventas } from "@/db/schema";
import { aplicarCobroRecuperado } from "./cobrarSuscripcion";
import { reconciliarCobrosEnCurso } from "./oneclickCobro";

const DIA_MS = 24 * 60 * 60 * 1000;
/** Más viejo que esto no se resuelve solo: aplicar hoy un cobro de hace meses
 * le extendería el plan a quien ya lo arregló por otra vía. */
const VENTANA_COBROS_MS = 7 * DIA_MS;

/** Cron (ver /api/pagos/webpay/conciliar): le pregunta a Transbank por los
 * cobros del plan que quedaron "en_curso". Sin esto solo se resolvían al
 * próximo intento de cobro, que puede ser al día siguiente o nunca (tarjeta
 * cancelada entremedio): el cliente pagado aparecía vencido en el mesón. */
export async function conciliarCobrosPlan(esperaMs = 5 * 60 * 1000): Promise<{ patente: string; resultado: string }[]> {
  const db = getDb();
  const ahora = Date.now();
  const pendientes = await db
    .selectDistinct({ id: cobrosOneclick.suscripcionId })
    .from(cobrosOneclick)
    .where(
      and(
        eq(cobrosOneclick.estado, "en_curso"),
        lt(cobrosOneclick.creadoEn, new Date(ahora - esperaMs).toISOString()),
        gte(cobrosOneclick.creadoEn, new Date(ahora - VENTANA_COBROS_MS).toISOString())
      )
    );
  if (!pendientes.length) return [];
  const suscripciones = await db.select().from(suscripcionesOneclick).where(inArray(suscripcionesOneclick.id, pendientes.map((p) => p.id)));
  const resultados: { patente: string; resultado: string }[] = [];
  for (const { id, patente } of suscripciones) {
    try {
      const aplicados = await db.transaction(async (tx) => {
        // El mismo candado de cobrarSuscripcion: si hay un cobro vivo se espera
        // a que termine, así lo que quede en_curso es de verdad huérfano.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
        const cobros = await reconciliarCobrosEnCurso(tx, id);
        // Se relee en cada vuelta: aplicar un cobro mueve proximoCobro.
        for (const cobro of cobros) {
          const [suscripcion] = await tx.select().from(suscripcionesOneclick).where(eq(suscripcionesOneclick.id, id));
          await aplicarCobroRecuperado(tx, suscripcion, cobro);
        }
        return cobros.length;
      });
      if (aplicados) console.error("Cobro del plan que había quedado en curso — conciliado", patente);
      resultados.push({ patente, resultado: aplicados ? "aprobada" : "cerrada" });
    } catch (error) {
      console.error("No se pudo conciliar el cobro del plan", patente, error);
      resultados.push({ patente, resultado: "sin_respuesta" });
    }
  }
  return resultados;
}

export type PagoSinEntregar = { patente: string; monto: number; fecha: string };

/** Pagos que Transbank aprobó y quedaron sin venta: el cliente pagó y no tiene
 * su plan o lavado. Todos los caminos de pago los dejan con ventaId null. Si
 * después se cargó a mano (una venta de esa patente por el mismo monto), ya no
 * se avisa: repetirlo invitaba a cargarlo dos veces. */
export async function pagosSinEntregar(dias = 7): Promise<PagoSinEntregar[]> {
  const db = getDb();
  const desde = new Date(Date.now() - dias * DIA_MS).toISOString();
  const sinCargarAMano = (patente: SQLWrapper, monto: SQLWrapper, fecha: SQLWrapper) =>
    notExists(
      db
        .select({ uno: sql`1` })
        .from(ventas)
        .where(and(sql`${ventas.patente} = ${patente}`, sql`${ventas.precio} = ${monto}`, sql`${ventas.fecha} >= ${fecha}`))
    );
  const [webpay, planes, compras] = await Promise.all([
    db
      .select({ patente: pagosWebpay.patente, monto: pagosWebpayItems.monto, fecha: pagosWebpay.creadoEn })
      .from(pagosWebpayItems)
      .innerJoin(pagosWebpay, eq(pagosWebpay.buyOrder, pagosWebpayItems.buyOrder))
      .where(
        and(
          eq(pagosWebpay.estado, "aprobada"),
          isNull(pagosWebpayItems.ventaId),
          gte(pagosWebpay.creadoEn, desde),
          sinCargarAMano(pagosWebpay.patente, pagosWebpayItems.monto, pagosWebpay.creadoEn)
        )
      ),
    db
      .select({ patente: suscripcionesOneclick.patente, monto: cobrosOneclick.monto, fecha: cobrosOneclick.creadoEn })
      .from(cobrosOneclick)
      .innerJoin(suscripcionesOneclick, eq(suscripcionesOneclick.id, cobrosOneclick.suscripcionId))
      .where(
        and(
          eq(cobrosOneclick.estado, "aprobada"),
          isNull(cobrosOneclick.ventaId),
          gte(cobrosOneclick.creadoEn, desde),
          sinCargarAMano(suscripcionesOneclick.patente, cobrosOneclick.monto, cobrosOneclick.creadoEn)
        )
      ),
    db
      .select({ patente: comprasOneclick.patente, monto: comprasOneclick.monto, fecha: comprasOneclick.creadoEn })
      .from(comprasOneclick)
      .where(
        and(
          eq(comprasOneclick.estado, "aprobada"),
          isNull(comprasOneclick.ventaId),
          gte(comprasOneclick.creadoEn, desde),
          sinCargarAMano(comprasOneclick.patente, comprasOneclick.monto, comprasOneclick.creadoEn)
        )
      ),
  ]);
  return [...webpay, ...planes, ...compras].sort((a, b) => b.fecha.localeCompare(a.fecha));
}
