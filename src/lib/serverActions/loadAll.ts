"use server";

import * as dataAccess from "@/lib/dataAccess";
import { MODULOS_VEN_MOVIMIENTOS, soloLoDeSusModulos, tieneAlguno } from "@/lib/datosPorPerfil";
import { sesionActual, tieneAlgunModulo } from "@/lib/session";
import type { Cupon, PerfilPublico } from "@/types";

// Toda función exportada de este archivo es un endpoint POST invocable desde
// afuera sin pasar por la UI (ver el comentario de @/lib/serverActions), y el
// id de la acción viaja en el bundle público porque AppContext —un componente
// "use client"— las importa. El chequeo Origin/Host que Next.js aplica solo
// frena a un navegador en otro origen, no a un curl que manda el Origin que
// quiera. Por eso todo lo que devuelva datos de negocio exige sesión acá, y
// entrega solo lo que muestran los módulos de ese perfil (ver datosPorPerfil):
// esconder el botón no basta si los datos igual llegan al celular.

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
  const sesion = await sesionActual();
  if (!sesion) throw new Error("Sin sesión");
  return soloLoDeSusModulos(await dataAccess.loadCore(), sesion);
}

export async function loadHistorial(): Promise<dataAccess.AppDataHistorial> {
  const sesion = await sesionActual();
  if (!sesion) throw new Error("Sin sesión");
  return dataAccess.loadHistorial(tieneAlguno(sesion.modulos, MODULOS_VEN_MOVIMIENTOS));
}

/** Historial de descuentos vencidos, para Estadísticas y Tickets y descuentos
 * (ver useDescuentosVencidos): la carga inicial no los trae. */
export async function loadDescuentosVencidos(): Promise<Cupon[]> {
  if (!(await tieneAlgunModulo(["empresa", "stats"]))) throw new Error("Sin acceso");
  return dataAccess.loadDescuentosVencidos();
}
