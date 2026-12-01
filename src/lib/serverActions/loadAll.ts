"use server";

import * as dataAccess from "@/lib/dataAccess";
import { tieneSesionValida } from "@/lib/session";
import type { AppData, PerfilPublico } from "@/types";

// Toda función exportada de este archivo es un endpoint POST invocable desde
// afuera sin pasar por la UI (ver el comentario de @/lib/serverActions), y el
// id de la acción viaja en el bundle público porque AppContext —un componente
// "use client"— las importa. El chequeo Origin/Host que Next.js aplica solo
// frena a un navegador en otro origen, no a un curl que manda el Origin que
// quiera. Por eso todo lo que devuelva datos de negocio exige sesión acá.

/**
 * Lo ÚNICO que se puede pedir sin haber iniciado sesión: id/nombre/modulos/
 * icono de los perfiles, que es lo que LoginScreen necesita para pintar el
 * selector "¿Quién eres?". Nunca incluye la clave.
 *
 * Antes esta necesidad era la excusa por la que loadCore() entera viajaba sin
 * chequeo — y con ella `clientes` (nombre/email/teléfono/RUT/dirección de
 * todos), la cartola bancaria, la contabilidad completa y los contratos del
 * personal, para cualquiera que hiciera un POST con el id de la acción.
 */
export async function loadPerfilesLogin(): Promise<PerfilPublico[]> {
  return dataAccess.loadPerfilesLogin();
}

export async function loadCore(): Promise<dataAccess.AppDataCore> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return dataAccess.loadCore();
}

export async function loadHistorial(): Promise<dataAccess.AppDataHistorial> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return dataAccess.loadHistorial();
}

/** El historial más atrás de lo que trae el login, para las pantallas que lo
 * necesitan (ver asegurarHistorial en @/context/AppContext). `desde` es
 * YYYY-MM-DD; null = todo. No se acepta un `hasta`: las pantallas filtran su
 * período en memoria y el cache del contexto razona con un solo corte. */
export async function loadHistorialRango(desde: string | null): Promise<dataAccess.AppDataHistorialRango> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return dataAccess.loadHistorialRango(typeof desde === "string" && /^\d{4}-\d{2}-\d{2}$/.test(desde) ? desde : null);
}

/** Ventas, ingresos y cupones completos de un cliente, para la ficha y el
 * mesón (ver loadHistorialCliente en @/lib/dataAccess/loadAll). */
export async function loadHistorialCliente(clienteId: string): Promise<dataAccess.AppDataHistorialCliente> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return dataAccess.loadHistorialCliente(clienteId);
}

export async function loadAll(): Promise<AppData> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return dataAccess.loadAll();
}
