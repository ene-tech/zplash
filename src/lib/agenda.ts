import { esTarjetaWeb, fmtCLP, PREFIJO_VENTA_REEMBOLSO, sumarDias } from "@/lib/helpers";
import { TAMANO_LABEL, TAMANOS_VEHICULO, type BloqueoAgenda, type Cita, type HorarioAgenda, type TamanoVehiculo, type Venta } from "@/types";

// Circuito interno del vehículo, en el orden en que normalmente ocurre;
// "no_asistio"/"cancelada" son salidas fuera de ese camino feliz. Compartido
// entre la tabla "Citas del día" de la Agenda y la columna Status del log de
// Servicios registrados: ambas muestran/editan el mismo Cita.estado.
export const ESTADOS_CITA: { valor: Cita["estado"]; label: string }[] = [
  { valor: "agendado", label: "Agendado" },
  { valor: "recibido", label: "Recibido" },
  { valor: "en_limpieza", label: "En Limpieza" },
  { valor: "listo_entrega", label: "Listo para Entrega" },
  { valor: "retirado", label: "Retirado" },
  { valor: "no_asistio", label: "No asistió" },
  { valor: "cancelada", label: "Cancelada" },
];

// Estados que cierran el circuito de un vehículo (ya se fue, o la cita no
// llegó a completarse): una vez ahí, el status queda bloqueado — corregir un
// error implica crear una cita nueva, no reabrir esta.
const ESTADOS_FINALES: Cita["estado"][] = ["retirado", "no_asistio", "cancelada"];

export function esEstadoFinal(estado: Cita["estado"]): boolean {
  return ESTADOS_FINALES.includes(estado);
}

// Orden del circuito antes de "retirado": no se puede retroceder a un paso
// anterior (p. ej. de "en_limpieza" a "recibido") aunque el estado actual no
// sea final. "retirado"/"no_asistio"/"cancelada" ya están cubiertos por
// esEstadoFinal, así que no forman parte de esta secuencia.
const ORDEN_ESTADOS_PROCESO: Cita["estado"][] = ["agendado", "recibido", "en_limpieza", "listo_entrega"];

export function esRetrocesoInvalido(estadoActual: Cita["estado"], estadoDestino: Cita["estado"]): boolean {
  const idxActual = ORDEN_ESTADOS_PROCESO.indexOf(estadoActual);
  const idxDestino = ORDEN_ESTADOS_PROCESO.indexOf(estadoDestino);
  if (idxActual === -1 || idxDestino === -1) return false;
  return idxDestino < idxActual;
}

// Estados en los que el vehículo ya está físicamente en el local: antes de
// "recibido" (o sea "agendado") todavía no ha llegado, así que no se le
// puede dar ingreso al túnel por un Lavado Completo Detailing vendido de
// antemano (ver registrarIngresoDetailing en lib/logic, único llamador
// que depende de este chequeo vía citaDetailingPendiente en OperadorResult.tsx).
const ESTADOS_INGRESO_TUNEL_DETAILING: Cita["estado"][] = ["recibido", "en_limpieza", "listo_entrega"];

export function puedeIngresarTunelDetailing(estado: Cita["estado"]): boolean {
  return ESTADOS_INGRESO_TUNEL_DETAILING.includes(estado);
}

/**
 * Ventas de cada hora agendada, por id de cita. Salen de las ventas y no de las
 * notas de la cita, que no cambian al devolver el pago. Lo devuelto por completo
 * no cuenta; con una devolución parcial la hora sigue pagada.
 */
export function ventasPorCita(ventas: Venta[]): Map<string, Venta[]> {
  // Índice aparte: el panel trae todas las ventas, y buscar cada devolución
  // recorriendo la lista se siente en los celulares del mesón.
  const devuelto = new Map(ventas.filter((v) => v.id.startsWith(PREFIJO_VENTA_REEMBOLSO)).map((v) => [v.id, -v.precio]));
  const porCita = new Map<string, Venta[]>();
  for (const v of ventas) {
    if (!v.citaId) continue;
    const monto = devuelto.get(PREFIJO_VENTA_REEMBOLSO + v.id);
    if (monto !== undefined && monto >= v.precio) continue;
    porCita.set(v.citaId, [...(porCita.get(v.citaId) ?? []), v]);
  }
  return porCita;
}

/** Lo que el mesón tiene que saber de una hora pagada en la web, o null si no
 * se pagó ahí. `ventas` son todas las de esa hora (ver ventasPorCita), también
 * la del mesón. En rojo, lo que hay que devolver. */
export function avisoPagoWeb(estado: Cita["estado"], ventas: Venta[] = []): { cls: "ok" | "bad"; texto: string } | null {
  const web = ventas.filter((v) => esTarjetaWeb(v.creadoPor));
  if (!web.length) return null;
  if (web.length > 1) return { cls: "bad", texto: `Pagada ${web.length} veces en la web: devolver` };
  if (ventas.length > 1) return { cls: "bad", texto: "Pagada en la web y cobrada en el local: devolver" };
  if (estado === "cancelada") return { cls: "bad", texto: "Pagada en la web: devolver o dar otra hora" };
  return { cls: "ok", texto: `Pagada en la web: ${fmtCLP(web[0].precio)}` };
}

/** Nota con que nace una hora agendada en la web. El auto y el tamaño solo
 * quedan acá: el mesón los lee de vuelta al cobrarla (autoYTamanoDeNota). */
export function notaReservaWeb(auto?: string | null, tamano?: TamanoVehiculo | null): string {
  return `Agendada en la web sin pago${auto ? ` · ${auto}` : ""}${tamano ? ` · tamaño ${TAMANO_LABEL[tamano]}` : ""} · se cobra en el local`;
}

export function autoYTamanoDeNota(nota = ""): { auto: string; tamano: TamanoVehiculo | null } {
  const [, auto = "", letra] = nota.match(/^Agendada en la web(?: sin pago)?(?: · (.+?))? · tamaño (\w+)/) ?? [];
  return { auto, tamano: TAMANOS_VEHICULO.find((t) => TAMANO_LABEL[t] === letra) ?? null };
}

/** Notas de una hora web ya pagada. La reserva las deja diciendo que se cobra
 * en el local, y el panel puede volver a guardarlas así después del pago. */
export function notasDeHoraPagada(notas?: string | null, como = "PAGADA en la web"): string | null {
  return notas?.replace(" sin pago", "").replace("se cobra en el local", como) ?? null;
}

export function minutosDesdeMedianoche(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** 0=domingo … 6=sábado, calculado sin desfase de timezone sobre una fecha "YYYY-MM-DD". */
export function diaSemanaDe(fecha: string): number {
  return new Date(`${fecha}T00:00:00`).getDay();
}

/** Lunes de la semana que contiene `fecha` (la vista semanal parte en lunes, no en domingo). */
export function lunesDe(fecha: string): string {
  const dia = diaSemanaDe(fecha);
  return sumarDias(fecha, dia === 0 ? -6 : 1 - dia);
}

export function seSuperponen(aInicio: number, aFin: number, bInicio: number, bFin: number): boolean {
  return aInicio < bFin && aFin > bInicio;
}

/**
 * Valida una cita propuesta (fecha + hora + duración) contra el horario
 * semanal, los bloqueos puntuales y las citas ya existentes ese día
 * (capacidad 1: un lavadero no puede tener dos citas superpuestas).
 * Devuelve un mensaje de error, o null si el horario está disponible —
 * mismo criterio que validarDisponibilidad() en la Agenda de ConsultaPro,
 * adaptado a un horario único para todo el negocio (no por profesional) y
 * con el chequeo de choque contra otras citas que allá no hacía falta.
 * `citaIdExcluir` permite validar al editar una cita ya guardada sin que
 * choque consigo misma.
 */
export function validarDisponibilidad(
  fecha: string,
  hora: string,
  duracionMinutos: number,
  horarios: HorarioAgenda[],
  bloqueos: BloqueoAgenda[],
  citasDelDia: Cita[],
  citaIdExcluir?: string
): string | null {
  const diaSemana = diaSemanaDe(fecha);
  const inicio = minutosDesdeMedianoche(hora);
  const fin = inicio + duracionMinutos;

  const horariosDelDia = horarios.filter((h) => h.diaSemana === diaSemana);
  const dentroDeHorario = horariosDelDia.some(
    (h) => minutosDesdeMedianoche(h.horaInicio) <= inicio && minutosDesdeMedianoche(h.horaFin) >= fin
  );
  if (!dentroDeHorario) return "Ese horario está fuera del horario de atención.";

  const bloqueado = bloqueos.some((b) => {
    if (b.fecha !== fecha) return false;
    if (b.todoElDia) return true;
    if (!b.horaInicio || !b.horaFin) return false;
    return seSuperponen(inicio, fin, minutosDesdeMedianoche(b.horaInicio), minutosDesdeMedianoche(b.horaFin));
  });
  if (bloqueado) return "Ese horario está bloqueado.";

  const chocaConCita = citasDelDia.some((c) => {
    if (c.id === citaIdExcluir || c.estado === "cancelada") return false;
    const inicioCita = new Date(c.fechaHora);
    const inicioCitaMin = inicioCita.getHours() * 60 + inicioCita.getMinutes();
    return seSuperponen(inicio, fin, inicioCitaMin, inicioCitaMin + c.duracionMinutos);
  });
  if (chocaConCita) return "Ya hay una cita agendada en ese horario.";

  return null;
}
