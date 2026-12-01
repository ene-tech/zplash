import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { atribucionCampana, cobrosOneclick, pagosWebpay, pagosWebpayItems } from "@/db/schema";
import { uid } from "@/lib/helpers/ids";
import { COOKIE_ATRIBUCION, parsearAtribucion, toqueVigente, type AtribucionGuardada, type Toque, type ToqueNombre } from "./visita";

// Persiste la marca de la visita junto al pago, para unirla después a la
// venta y al buyOrder de Transbank. Si la tabla todavía no existe (el SQL de
// supabase/atribucion-campana-2026-11-30.sql no se aplicó), esto no puede
// tumbar el cobro: se anota y se sigue.

function leerCookie(request: NextRequest): string | null {
  try {
    return request.cookies?.get(COOKIE_ATRIBUCION)?.value ?? null;
  } catch {
    return null;
  }
}

function fila(
  toque: ToqueNombre,
  t: Toque,
  clave: { buyOrder?: string; suscripcionId?: string },
  meta: AtribucionGuardada
) {
  return {
    id: `${uid()}-${toque === "primera" ? "p" : "u"}`,
    toque,
    buyOrder: clave.buyOrder ?? null,
    suscripcionId: clave.suscripcionId ?? null,
    utmSource: t.utm_source ?? null,
    utmMedium: t.utm_medium ?? null,
    utmCampaign: t.utm_campaign ?? null,
    utmContent: t.utm_content ?? null,
    utmTerm: t.utm_term ?? null,
    fbclid: t.fbclid ?? null,
    ctwaClid: t.ctwa_clid ?? null,
    fbc: meta.fbc ?? null,
    fbp: meta.fbp ?? null,
    ruta: t.ruta ?? null,
    capturadoEn: new Date(t.en).toISOString(),
  };
}

/** La guarda al iniciar el pago (antes de irse a Transbank), con el buyOrder
 * de Webpay o el id de la suscripción Oneclick. La venta todavía no existe. */
export async function guardarAtribucionPendiente(
  request: NextRequest,
  clave: { buyOrder?: string; suscripcionId?: string }
): Promise<void> {
  const raw = leerCookie(request);
  if (!raw || (!clave.buyOrder && !clave.suscripcionId)) return;
  const ahora = Date.now();
  const guardada = parsearAtribucion(raw, ahora);
  if (!guardada) return;
  const toques = (
    [
      ["primera", toqueVigente(guardada.primera, ahora)],
      ["ultima", toqueVigente(guardada.ultima, ahora)],
    ] as const
  ).filter((par): par is readonly [ToqueNombre, Toque] => !!par[1]);
  if (toques.length === 0) return;

  try {
    const db = getDb();
    const pendiente = and(
      clave.buyOrder ? eq(atribucionCampana.buyOrder, clave.buyOrder) : eq(atribucionCampana.suscripcionId, clave.suscripcionId!),
      isNull(atribucionCampana.ventaId)
    );
    await db.delete(atribucionCampana).where(pendiente);
    await db.insert(atribucionCampana).values(toques.map(([nombre, toque]) => fila(nombre, toque, clave, guardada)));
  } catch (error) {
    console.error("No se pudo guardar la atribución de la visita", error);
  }
}

async function asignarVenta(donde: ReturnType<typeof and>, ventaIds: string[], extra: { buyOrder?: string }): Promise<void> {
  const ids = [...new Set(ventaIds.filter((id): id is string => !!id))];
  if (ids.length === 0 || !donde) return;
  const db = getDb();
  if (ids.length === 1) {
    await db.update(atribucionCampana).set({ ventaId: ids[0], ...extra }).where(donde);
    return;
  }
  // Un carrito Webpay deja varias ventas con el mismo buyOrder. Cada una
  // queda con su copia de la marca para poder agrupar directo por venta.
  const filas = await db.select().from(atribucionCampana).where(donde);
  if (filas.length === 0) return;
  await db
    .update(atribucionCampana)
    .set({ ventaId: ids[0], ...extra })
    .where(inArray(atribucionCampana.id, filas.map((f) => f.id)));
  const copias = ids.slice(1).flatMap((ventaId) =>
    filas.map((f) => ({
      ...f,
      id: `${uid()}-c`,
      ventaId,
      buyOrder: extra.buyOrder ?? f.buyOrder,
      creadoEn: new Date().toISOString(),
    }))
  );
  if (copias.length) await db.insert(atribucionCampana).values(copias);
}

/** Después de que Webpay confirmó y se creó la venta. Idempotente: si ya
 * tenía venta_id, no hace nada. */
export async function enlazarAtribucionWebpay(buyOrder: string): Promise<void> {
  try {
    const db = getDb();
    const items = await db
      .select({ ventaId: pagosWebpayItems.ventaId })
      .from(pagosWebpayItems)
      .where(eq(pagosWebpayItems.buyOrder, buyOrder));
    const [pago] = await db.select({ ventaId: pagosWebpay.ventaId }).from(pagosWebpay).where(eq(pagosWebpay.buyOrder, buyOrder)).limit(1);
    const donde = and(eq(atribucionCampana.buyOrder, buyOrder), isNull(atribucionCampana.ventaId));
    await asignarVenta(donde, [pago?.ventaId ?? null, ...items.map((i) => i.ventaId)].filter((id): id is string => !!id), {});
  } catch (error) {
    console.error("No se pudo unir la atribución a la venta Webpay", buyOrder, error);
  }
}

/** Primer cobro de la inscripción (no el cron). Las dos filas de la
 * suscripción que todavía no tienen venta quedan apuntando a este buyOrder. */
export async function enlazarAtribucionOneclick(suscripcionId: string, cobro: { buyOrder: string; ventaId: string }): Promise<void> {
  try {
    const donde = and(eq(atribucionCampana.suscripcionId, suscripcionId), isNull(atribucionCampana.ventaId));
    await asignarVenta(donde, [cobro.ventaId], { buyOrder: cobro.buyOrder });
  } catch (error) {
    console.error("No se pudo unir la atribución al cobro Oneclick", suscripcionId, error);
  }
}

/** Reintento del retorno, cuando el primer request ya cobró pero no alcanzó
 * a unir la venta. Solo el cobro de los últimos 10 minutos: una renovación
 * del cron que caiga después no hereda la campaña. */
export async function enlazarAtribucionOneclickReciente(suscripcionId: string): Promise<void> {
  try {
    const db = getDb();
    const [cobro] = await db
      .select({
        id: cobrosOneclick.id,
        ventaId: cobrosOneclick.ventaId,
        recien: sql<boolean>`${cobrosOneclick.creadoEn} > now() - interval '10 minutes'`,
      })
      .from(cobrosOneclick)
      .where(and(eq(cobrosOneclick.suscripcionId, suscripcionId), eq(cobrosOneclick.estado, "aprobada")))
      .orderBy(desc(cobrosOneclick.creadoEn))
      .limit(1);
    if (!cobro?.recien || !cobro.ventaId) return;
    await enlazarAtribucionOneclick(suscripcionId, { buyOrder: cobro.id, ventaId: cobro.ventaId });
  } catch (error) {
    console.error("No se pudo unir la atribución al cobro Oneclick", suscripcionId, error);
  }
}
