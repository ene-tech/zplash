import "server-only";
import { and, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, suscripcionesOneclick } from "@/db/schema";
import { getClientesByIds } from "@/lib/dataAccess/clientes";
import { insertAuditoria } from "@/lib/dataAccess/auditoria";
import { ESTADOS_TARJETA_VIVA, esNombreVacio } from "@/lib/helpers";

// "Mis datos" del portal cliente (web y app): el propio cliente corrige su
// nombre y su teléfono (el correo no se cambia desde el portal). Se aplica a TODAS las fichas de la cuenta (las de la
// sesión más cualquier otra con el mismo correo, igual que eliminarCuenta),
// porque la cuenta es la persona, no la patente.
//
// Cada cambio deja auditoría con usuario "Portal Cliente", que es lo que lee
// CambiosContactoCliente para mostrarle al mesón y al admin quién lo cambió.

const USUARIO = "Portal Cliente";

async function fichasDeLaCuenta(email: string, clienteIds: string[]) {
  const porCorreo = sql`lower(${clientes.email}) = ${email.trim().toLowerCase()}`;
  const filas = await getDb()
    .select({ id: clientes.id })
    .from(clientes)
    .where(clienteIds.length ? or(porCorreo, inArray(clientes.id, clienteIds)) : porCorreo);
  return filas.length ? getClientesByIds(filas.map((f) => f.id)) : [];
}

// Solo las tarjetas vivas: por patente también aparecen suscripciones
// canceladas de un dueño anterior del auto, que no hay que reescribir.
// (cliente_id viene casi siempre null en Oneclick, por eso va por patente.)
function suscripcionesVivasDe(patentes: string[], ids: string[]) {
  return and(
    or(inArray(suscripcionesOneclick.patente, patentes.length ? patentes : [""]), inArray(suscripcionesOneclick.clienteId, ids)),
    inArray(suscripcionesOneclick.estado, ESTADOS_TARJETA_VIVA)
  );
}

export async function cambiarTelefonoCuenta(email: string, clienteIds: string[], telefono: string): Promise<boolean> {
  const fichas = await fichasDeLaCuenta(email, clienteIds);
  if (!fichas.length) return false;
  const ids = fichas.map((c) => c.id);
  const patentes = fichas.map((c) => c.patente).filter((p): p is string => !!p);
  try {
    await getDb().transaction(async (tx) => {
      await tx.update(clientes).set({ telefono }).where(inArray(clientes.id, ids));
      // El aviso de cobro automático sale con el teléfono copiado a la
      // suscripción al inscribir la tarjeta, no con el de la ficha: se
      // actualiza aunque la ficha ya tuviera este número.
      await tx.update(suscripcionesOneclick).set({ telefono }).where(suscripcionesVivasDe(patentes, ids));
    });
  } catch (error) {
    console.error("Mis datos: no se pudo cambiar el teléfono", ids, error);
    return false;
  }
  const cambiadas = fichas.filter((c) => (c.telefono || "") !== telefono);
  await insertAuditoria(
    cambiadas.map((c) => ({
      tabla: "clientes",
      registroId: c.id,
      accion: "update" as const,
      datosAnteriores: { telefono: c.telefono || null },
      datosNuevos: { telefono },
      usuario: USUARIO,
    }))
  );
  return true;
}

/** A diferencia del teléfono, no va a todas las fichas: "Agregar patente" pide
 * un nombre de referencia por vehículo ("Auto de Juan") y lo guarda en la misma
 * columna. Solo cambian las que tenían el nombre que el cliente vio en pantalla
 * (`anterior`) y las que no tienen ninguno. */
export async function cambiarNombreCuenta(email: string, clienteIds: string[], nombre: string, anterior: string): Promise<boolean> {
  const igual = (n: string) => n.trim().toLowerCase();
  const suyas = (await fichasDeLaCuenta(email, clienteIds)).filter((c) => esNombreVacio(c.nombre) || igual(c.nombre) === igual(anterior));
  if (!suyas.length) return false;
  const fichas = suyas.filter((c) => c.nombre !== nombre);
  if (!fichas.length) return true;
  const ids = fichas.map((c) => c.id);
  try {
    await getDb().update(clientes).set({ nombre }).where(inArray(clientes.id, ids));
  } catch (error) {
    console.error("Mis datos: no se pudo cambiar el nombre", ids, error);
    return false;
  }
  await insertAuditoria(
    fichas.map((c) => ({
      tabla: "clientes",
      registroId: c.id,
      accion: "update" as const,
      datosAnteriores: { nombre: c.nombre || null },
      datosNuevos: { nombre },
      usuario: USUARIO,
    }))
  );
  return true;
}
