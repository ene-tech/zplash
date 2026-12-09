import "server-only";

import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cajasChicas } from "@/db/schema";
import type { CajaChica } from "@/types";

type Fila = typeof cajasChicas.$inferSelect;

function cajaChicaFromRow(r: Fila): CajaChica {
  return {
    id: r.id,
    nombre: r.nombre,
    responsable: r.responsable,
    montoFondo: r.montoFondo,
    activa: r.activa,
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor ?? undefined,
  };
}

/** null = no se pudo leer (p. ej. la tabla aún no existe). */
export async function listarCajasChicas(): Promise<CajaChica[] | null> {
  try {
    const filas = await getDb()
      .select()
      .from(cajasChicas)
      .orderBy(asc(cajasChicas.nombre));
    return filas.map(cajaChicaFromRow);
  } catch (error) {
    console.error("Error listando cajas chicas", error);
    return null;
  }
}

export async function obtenerCajaChica(id: string): Promise<CajaChica | null> {
  const [fila] = await getDb()
    .select()
    .from(cajasChicas)
    .where(eq(cajasChicas.id, id));
  return fila ? cajaChicaFromRow(fila) : null;
}

export async function guardarCajaChica(c: CajaChica): Promise<boolean> {
  const fila = {
    id: c.id,
    nombre: c.nombre,
    responsable: c.responsable,
    montoFondo: c.montoFondo,
    activa: c.activa,
    creadoEn: c.creadoEn,
    creadoPor: c.creadoPor ?? null,
  };
  try {
    await getDb()
      .insert(cajasChicas)
      .values(fila)
      .onConflictDoUpdate({
        target: cajasChicas.id,
        // Quién y cuándo la creó no se reescribe al editarla.
        set: {
          nombre: fila.nombre,
          responsable: fila.responsable,
          montoFondo: fila.montoFondo,
          activa: fila.activa,
        },
      });
    return true;
  } catch (error) {
    console.error("Error guardando caja chica", error);
    return false;
  }
}
