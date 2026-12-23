import "server-only";

import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cobrosOneclick, suscripcionesOneclick } from "@/db/schema";
import { planAMedias, type PlanAMedias } from "@/lib/helpers/planAMedias";

/** El plan a medio cerrar de una patente (ver planAMedias), o null. Solo las
 * columnas que usa: el token y el tbkUser no salen de acá. */
export async function buscarPlanAMedias(patente: string): Promise<PlanAMedias | null> {
  const db = getDb();
  const [s] = await db
    .select({
      id: suscripcionesOneclick.id,
      estado: suscripcionesOneclick.estado,
      plan: suscripcionesOneclick.plan,
      soloCompras: suscripcionesOneclick.soloCompras,
      tbkUser: suscripcionesOneclick.tbkUser,
      tokenInscripcion: suscripcionesOneclick.tokenInscripcion,
      creadoEn: suscripcionesOneclick.creadoEn,
      actualizadoEn: suscripcionesOneclick.actualizadoEn,
    })
    .from(suscripcionesOneclick)
    .where(eq(suscripcionesOneclick.patente, patente))
    .limit(1);
  // La guardada al comprar tickets no es un plan: no hay nada a medio cerrar.
  if (!s || s.soloCompras) return null;
  const [ultimoCobro] =
    s.estado === "activa"
      ? await db
          .select({ estado: cobrosOneclick.estado, fecha: cobrosOneclick.creadoEn })
          .from(cobrosOneclick)
          .where(eq(cobrosOneclick.suscripcionId, s.id))
          .orderBy(desc(cobrosOneclick.creadoEn))
          .limit(1)
      : [];
  return planAMedias(s, ultimoCobro);
}
