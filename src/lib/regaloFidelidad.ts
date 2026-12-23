import "server-only";

import { and, eq, gte, inArray, isNotNull, like, notExists, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, cupones, ingresos } from "@/db/schema";
import { generarCodigoCupon, inicioDelDiaSantiago } from "@/lib/helpers/cupones";
import { finDelDiaSantiago } from "@/lib/helpers/fechas";
import { cierresFidelidad, DIAS_REGALO_FIDELIDAD, FIDELIDAD_DESDE, LOTE_REGALO_FIDELIDAD, PREFIJO_ID_REGALO } from "@/lib/helpers/fidelidad";
import { correoDeCuenta } from "@/lib/helpers/niveles";

/** Los tickets de regalo que le faltan a una cuenta: uno por tarjeta llena,
 * menos los `emitidos` (ids). El id lleva el lavado que llenó la tarjeta. Sin
 * patente: lo usa cualquiera, así se puede regalar. */
export function regalosPorEmitir(
  email: string,
  lavados: Parameters<typeof cierresFidelidad>[0],
  emitidos: readonly string[],
  ahora: Date = new Date()
): (typeof cupones.$inferInsert)[] {
  const yaEmitidos = new Set(emitidos);
  const cierres = cierresFidelidad(lavados).map((id) => PREFIJO_ID_REGALO + id);
  const faltan = cierres.length - yaEmitidos.size;
  if (faltan <= 0) return [];
  const codigos = new Set<string>();
  return cierres
    .filter((id) => !yaEmitidos.has(id))
    .slice(-faltan)
    .map((id) => {
      const codigo = generarCodigoCupon(codigos);
      codigos.add(codigo);
      return {
        id,
        codigo,
        nombreLote: LOTE_REGALO_FIDELIDAD,
        fechaCaducidad: finDelDiaSantiago(new Date(ahora.getTime() + DIAS_REGALO_FIDELIDAD * 86400000)),
        creadoEn: ahora.toISOString(),
        creadoPor: "Automático (Fidelidad)",
        tipo: "vale",
        email,
      };
    });
}

/** Deja al día los regalos de las cuentas de estas fichas: emite los que
 * falten y trae los que quedaron con un correo que ya se corrigió. Devuelve
 * cuántos le aparecieron. La llama insertIngresos después de cada pasada y, de
 * respaldo, Mi Cuenta: compara contra el total de lavados, así que una vez que
 * falle la repara la siguiente. */
export async function emitirRegalosFidelidad(clienteIds: string[]): Promise<number> {
  const ids = [...new Set(clienteIds.filter(Boolean))];
  if (!ids.length) return 0;
  const db = getDb();
  const fichas = await db.select({ email: clientes.email }).from(clientes).where(inArray(clientes.id, ids));
  let nuevos = 0;
  for (const email of new Set(fichas.flatMap((f) => correoDeCuenta(f.email) ?? []))) {
    nuevos += await db.transaction(async (tx) => {
      // Candado por cuenta: dos autos del mismo correo que pasan a la vez no
      // emiten dos regalos por la misma tarjeta.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"fidelidad:" + email}))`);
      const deSusAutos = inArray(
        ingresos.clienteId,
        tx
          .select({ id: clientes.id })
          .from(clientes)
          .where(and(sql`lower(trim(${clientes.email})) = ${email}`, isNotNull(clientes.patente)))
      );
      const deLaCuenta = and(deSusAutos, gte(ingresos.fecha, inicioDelDiaSantiago(FIDELIDAD_DESDE)));
      // Todo el historial: con lo de antes de FIDELIDAD_DESDE se sabe si la
      // cuenta es antigua y parte sin los 2 sellos (ver sellosDePartida).
      const lavados = await tx
        .select({ id: ingresos.id, fecha: ingresos.fecha, esGarantia: ingresos.esGarantia, citaId: ingresos.citaId })
        .from(ingresos)
        .where(deSusAutos);
      if (!cierresFidelidad(lavados).length) return 0;
      const deSusLavados = inArray(
        cupones.id,
        tx.select({ id: sql<string>`${PREFIJO_ID_REGALO} || ${ingresos.id}` }).from(ingresos).where(deLaCuenta)
      );
      // Le corrigieron el correo a la ficha: el regalo sin usar se va con ella.
      // Si el correo anterior todavía tiene otro auto, es una cuenta que sigue
      // viva y el regalo es suyo: ahí el auto cambió de dueño.
      const movidos = await tx
        .update(cupones)
        .set({ email })
        .where(
          and(
            deSusLavados,
            eq(cupones.usado, false),
            sql`lower(${cupones.email}) <> ${email}`,
            notExists(
              tx
                .select({ id: clientes.id })
                .from(clientes)
                .where(and(sql`lower(trim(${clientes.email})) = lower(${cupones.email})`, isNotNull(clientes.patente)))
            )
          )
        )
        .returning({ id: cupones.id });
      // Por correo y también por lavado: un auto que cambia de cuenta llega con
      // lavados que ya dieron su regalo.
      const emitidos = await tx
        .select({ id: cupones.id })
        .from(cupones)
        .where(and(like(cupones.id, `${PREFIJO_ID_REGALO}%`), or(sql`lower(${cupones.email}) = ${email}`, deSusLavados)));
      const filas = regalosPorEmitir(email, lavados, emitidos.map((c) => c.id));
      if (!filas.length) return movidos.length;
      const emitidosAhora = await tx.insert(cupones).values(filas).onConflictDoNothing().returning({ id: cupones.id });
      return movidos.length + emitidosAhora.length;
    });
  }
  return nuevos;
}
