"use server";

import * as dataAccess from "@/lib/dataAccess";
import { esEstadoFinal, esRetrocesoInvalido } from "@/lib/agenda";
import { normPlate } from "@/lib/helpers";
import * as pagoCita from "@/lib/pagos/pagoCitaAgendada";
import { tieneModulo, tieneSesionValida } from "@/lib/session";
import type { BloqueoAgenda, Cita, HorarioAgenda } from "@/types";

export async function upsertHorariosAgenda(rows: HorarioAgenda[]): Promise<boolean> {
  if (!(await tieneModulo("agenda"))) return false;
  return dataAccess.upsertHorariosAgenda(rows);
}

export async function deleteHorariosAgenda(ids: string[]): Promise<boolean> {
  if (!(await tieneModulo("agenda"))) return false;
  return dataAccess.deleteHorariosAgenda(ids);
}

export async function upsertBloqueosAgenda(rows: BloqueoAgenda[]): Promise<boolean> {
  if (!(await tieneModulo("agenda"))) return false;
  return dataAccess.upsertBloqueosAgenda(rows);
}

export async function deleteBloqueosAgenda(ids: string[]): Promise<boolean> {
  if (!(await tieneModulo("agenda"))) return false;
  return dataAccess.deleteBloqueosAgenda(ids);
}

// A diferencia de lo anterior, las citas en sí se gatean con una sesión
// simple (igual que insertVentas/insertIngresos): las crea cualquier
// operador con acceso a Servicios Adicionales al registrar un vehículo, no
// solo quien administra la Agenda.
//
// El circuito del vehículo (Cita.estado) no debe retroceder ni reabrirse una
// vez en un estado final (ver esRetrocesoInvalido/esEstadoFinal en
// @/lib/agenda) — la UI ya deshabilita esas opciones en los <select> de
// Agenda/Servicios Adicionales, pero como todo Server Action queda invocable
// por POST directo (ver comentario al inicio de src/lib/serverActions/index.ts) y ya
// hubo un bug real de este tipo en otro llamador (registrarIngresoDetailing
// en @/lib/logic), acá se vuelve a comprobar contra el estado real en la
// base antes de escribir, en vez de confiar en el estado que traiga el
// cliente.
export async function upsertCitas(rows: Cita[]): Promise<boolean> {
  if (!(await tieneSesionValida())) return false;
  const estadosActuales = await dataAccess.getEstadosCitas(rows.map((r) => r.id));
  const filas = rows.map((r) => {
    const actual = estadosActuales.get(r.id);
    if (!actual) return r;
    if (esEstadoFinal(actual) || esRetrocesoInvalido(actual, r.estado)) return { ...r, estado: actual };
    return r;
  });
  return dataAccess.upsertCitas(filas);
}

/** Cambia solo el estado, con los mismos resguardos que upsertCitas. La cita que
 * todavía no está en la base va entera: el mesón registra el servicio y marca
 * "Recibido" al tiro, con el alta todavía en camino. */
export async function cambiarEstadoCitas(rows: Cita[]): Promise<boolean> {
  if (!(await tieneSesionValida())) return false;
  const estadosActuales = await dataAccess.getEstadosCitas(rows.map((r) => r.id));
  const validas = rows.filter((r) => {
    const actual = estadosActuales.get(r.id);
    return actual && !esEstadoFinal(actual) && !esRetrocesoInvalido(actual, r.estado);
  });
  const porCrear = rows.filter((r) => !estadosActuales.has(r.id));
  return (await dataAccess.upsertCitas(porCrear)) && dataAccess.cambiarEstadoCitas(validas);
}

/** Horas que esta patente agendó en la web, pagadas y por cobrar. Sin sesión
 * falla en vez de responder vacío: "no se pudo revisar" no es "no agendó". */
export async function horasWebDePatente(patente: string): ReturnType<typeof pagoCita.horasWebDePatente> {
  if (!(await tieneSesionValida())) throw new Error("Sin sesión");
  return pagoCita.horasWebDePatente(normPlate(patente));
}

export async function deleteCitas(ids: string[]): Promise<boolean> {
  if (!(await tieneSesionValida())) return false;
  return dataAccess.deleteCitas(ids);
}
