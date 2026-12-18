import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { auditoria } from "@/db/schema";
import type { AuditoriaEntrada, CambioContactoCliente } from "@/types";

// Log de auditoría: de solo escritura (append-only), nunca se actualiza ni
// se borra desde la app. Falla en silencio (solo loguea a consola) para que
// un problema con la auditoría nunca bloquee ni revierta la escritura de
// negocio real que la originó — ver cómo se llama desde commit() en
// AppContext.tsx (después de confirmar que la escritura principal sí ok).
export async function insertAuditoria(entradas: AuditoriaEntrada[]): Promise<boolean> {
  if (!entradas.length) return true;
  try {
    await getDb()
      .insert(auditoria)
      .values(
        entradas.map((e) => ({
          tabla: e.tabla,
          registroId: e.registroId,
          accion: e.accion,
          datosAnteriores: e.datosAnteriores ?? null,
          datosNuevos: e.datosNuevos ?? null,
          usuario: e.usuario,
        }))
      );
    return true;
  } catch (error) {
    console.error("Error guardando auditoría", error);
    return false;
  }
}

const CAMPOS_CONTACTO = ["nombre", "telefono", "email"] as const;

// "" y null (o el campo ausente) son lo mismo: vacío. Lo demás se compara tal
// cual se guardó.
function valorContacto(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

// Quién le cambió nombre, teléfono o correo a una ficha (ver "Cambios de
// contacto" en ClienteInfoModal y el mesón). Sale de las entradas "update"
// que commitClientes deja por cada guardado: datos_nuevos trae solo los
// campos tocados y datos_anteriores la ficha como estaba. El filtro por
// campo va en la base (`?|`): las visitas, que son casi todas las escrituras
// de la ficha, quedan fuera y un cambio viejo no se pierde detrás de ellas.
// Usa el índice (tabla, registro_id).
export async function getCambiosContactoCliente(clienteId: string, limite = 20): Promise<CambioContactoCliente[]> {
  const rows = await getDb()
    .select()
    .from(auditoria)
    .where(
      and(
        eq(auditoria.tabla, "clientes"),
        eq(auditoria.registroId, clienteId),
        eq(auditoria.accion, "update"),
        sql`${auditoria.datosNuevos} ?| array['nombre','telefono','email']`
      )
    )
    .orderBy(desc(auditoria.creadoEn))
    .limit(200);
  const cambios: CambioContactoCliente[] = [];
  for (const row of rows) {
    const nuevos = (row.datosNuevos ?? {}) as Record<string, unknown>;
    const anteriores = (row.datosAnteriores ?? {}) as Record<string, unknown>;
    for (const campo of CAMPOS_CONTACTO) {
      if (!(campo in nuevos)) continue;
      const antes = valorContacto(anteriores[campo]);
      const despues = valorContacto(nuevos[campo]);
      if (antes === despues) continue;
      cambios.push({ campo, antes, despues, usuario: row.usuario, fecha: row.creadoEn });
    }
    if (cambios.length >= limite) break;
  }
  return cambios.slice(0, limite);
}
