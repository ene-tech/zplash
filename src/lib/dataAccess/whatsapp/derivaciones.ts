import "server-only";

import { and, asc, eq, gt, isNull, lt, lte, ne, notExists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { conversacionesWhatsapp, derivacionesWhatsapp, mensajesWhatsapp } from "@/db/schema";
import { uid } from "@/lib/helpers";
import { escritoPorPersona } from "./conversaciones";

export async function registrarDerivacion(conversacionId: string, motivo: string): Promise<void> {
  await getDb().insert(derivacionesWhatsapp).values({ id: uid(), conversacionId, motivo });
}

/** Subconsulta: alguien del equipo escribió en el chat después de la derivación
 * (un envío que Meta rechazó no cuenta: al cliente no le llegó nada). */
function respuestaDePersona(hastaISO: string) {
  return getDb()
    .select({ id: mensajesWhatsapp.id })
    .from(mensajesWhatsapp)
    .where(
      and(
        eq(mensajesWhatsapp.conversacionId, derivacionesWhatsapp.conversacionId),
        escritoPorPersona(),
        or(isNull(mensajesWhatsapp.estado), ne(mensajesWhatsapp.estado, "fallido")),
        gt(mensajesWhatsapp.creadoEn, derivacionesWhatsapp.creadoEn),
        lte(mensajesWhatsapp.creadoEn, hastaISO)
      )
    );
}

/**
 * Derivación de esta conversación que nadie del equipo ha contestado, si la
 * hay: desde cuándo espera el cliente (la primera) y el último motivo.
 */
export async function derivacionPendiente(
  conversacionId: string,
  hastaISO: string = new Date().toISOString(),
  horas = 72
): Promise<{ desde: string; motivo: string } | undefined> {
  const limite = new Date(new Date(hastaISO).getTime() - horas * 3600_000).toISOString();
  const filas = await getDb()
    .select({ motivo: derivacionesWhatsapp.motivo, creadoEn: derivacionesWhatsapp.creadoEn })
    .from(derivacionesWhatsapp)
    .where(
      and(
        eq(derivacionesWhatsapp.conversacionId, conversacionId),
        gt(derivacionesWhatsapp.creadoEn, limite),
        lte(derivacionesWhatsapp.creadoEn, hastaISO),
        notExists(respuestaDePersona(hastaISO))
      )
    )
    .orderBy(asc(derivacionesWhatsapp.creadoEn));
  return filas.length ? { desde: filas[0].creadoEn, motivo: filas.at(-1)!.motivo } : undefined;
}

/**
 * Derivaciones sin contestar creadas después de `desdeISO` y con menos de
 * `maxRecordatorios` insistencias. Solo la última de cada conversación: si el
 * cliente insistió, hay una fila nueva y bastaría con avisar por esa.
 */
export async function derivacionesSinRespuesta(desdeISO: string, maxRecordatorios: number) {
  const posterior = alias(derivacionesWhatsapp, "posterior");
  return getDb()
    .select({
      id: derivacionesWhatsapp.id,
      conversacionId: derivacionesWhatsapp.conversacionId,
      motivo: derivacionesWhatsapp.motivo,
      recordatorios: derivacionesWhatsapp.recordatorios,
      ultimoAvisoEn: derivacionesWhatsapp.ultimoAvisoEn,
      creadoEn: derivacionesWhatsapp.creadoEn,
      nombreContacto: conversacionesWhatsapp.nombreContacto,
      telefono: conversacionesWhatsapp.telefono,
    })
    .from(derivacionesWhatsapp)
    .innerJoin(conversacionesWhatsapp, eq(conversacionesWhatsapp.id, derivacionesWhatsapp.conversacionId))
    .where(
      and(
        gt(derivacionesWhatsapp.creadoEn, desdeISO),
        lt(derivacionesWhatsapp.recordatorios, maxRecordatorios),
        notExists(respuestaDePersona(new Date().toISOString())),
        notExists(
          getDb()
            .select({ id: posterior.id })
            .from(posterior)
            .where(and(eq(posterior.conversacionId, derivacionesWhatsapp.conversacionId), gt(posterior.creadoEn, derivacionesWhatsapp.creadoEn)))
        )
      )
    );
}

export async function marcarRecordatorioDerivacion(id: string, recordatorios: number): Promise<void> {
  await getDb().update(derivacionesWhatsapp).set({ recordatorios, ultimoAvisoEn: new Date().toISOString() }).where(eq(derivacionesWhatsapp.id, id));
}
