import { minutosDesdeMedianoche, seSuperponen } from "@/lib/agenda";
import type { BloqueoAgenda, HorarioAgenda } from "@/types";

// Agenda pública de los servicios adicionales (/servicios/[id]): el cliente
// elige día y hora, paga por Webpay y la cita queda en la misma Agenda del
// mesón (capacidad 1, ver validarDisponibilidad en @/lib/agenda). A diferencia
// de esa, que corre en el navegador del operador (hora de Chile), esto corre
// en el server (UTC), así que toda hora se pasa explícitamente a Santiago.

/** Decisión del usuario (9-dic-2026): se puede comprar una hora de hoy si
 * faltan al menos 2 horas. */
export const ANTICIPACION_WEB_MIN = 120;
/** Hasta cuántos días adelante se ofrece. */
export const DIAS_AGENDA_WEB = 30;
/** Cada cuántos minutos arranca un cupo dentro del horario. */
export const PASO_AGENDA_WEB_MIN = 30;
/** La hora queda tomada mientras el cliente paga en Transbank; pasado esto sin
 * confirmar se libera sola (pago abandonado). */
export const RESERVA_PAGO_MIN = 20;
/** Estado de la cita mientras el pago no vuelve aprobado. No aparece en el
 * panel ni en Mi Cuenta (ver loadAll y /api/cliente/mi-cuenta). */
export const ESTADO_PENDIENTE_PAGO = "pendiente_pago";

/** La cita que reserva la hora de un pago se llama igual que el pago: así el
 * retorno de Transbank la encuentra sin columnas nuevas. */
export const citaIdDePago = (buyOrder: string) => `web-${buyOrder}`;

/** Decisión del usuario (18-dic-2026): los adicionales se agendan en la web
 * sin pagar y se cobran en el local. Para que nadie llene la agenda con
 * reservas falsas, una patente tiene a lo más este número de horas web
 * futuras a la vez (y lo mismo un celular). */
export const MAX_RESERVAS_WEB_POR_PATENTE = 2;
/** Tope global de reservas sin pago en 24 h (el local no atiende más que
 * esto en un día; pasado el tope se agenda por WhatsApp). */
export const MAX_RESERVAS_WEB_POR_DIA = 30;
/** Las reservas sin pago llevan este prefijo de id (las pagadas, "web-"). */
export const PREFIJO_CITA_SIN_PAGO = "agw-";
/** Campaña de mensajes_sms del aviso al agendar, y prefijo del recordatorio
 * del día anterior (uno por cita: así el cron sabe que ya salió). */
export const CAMPANA_SMS_CITA_AGENDADA = "cita-web-agendada";
export const campanaRecordatorioCita = (citaId: string) => `recordatorio-cita:${citaId}`;

const WHATSAPP_LOCAL = "+56 9 5796 9446";

/** "sábado 20 de diciembre" y "10:30", en hora de Chile. */
export function diaYHoraDeCita(fechaHora: string | Date): { dia: string; hora: string } {
  const { fecha, minutos } = enSantiago(fechaHora);
  return {
    dia: new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
    hora: `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`,
  };
}

/** "Hola María, " o "Hola, ". El nombre lo escribe cualquiera en un formulario
 * público y el SMS sale con nuestro remitente: solo se usa si son letras (con
 * apóstrofo o guion), así nadie manda un link a un número ajeno disfrazado de
 * nombre (revisión de seguridad, 18-dic-2026). Se filtra acá y no al reservar
 * para cubrir también el recordatorio de citas ya guardadas. */
function saludo(nombre: string): string {
  const primero = nombre.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}'-]{1,20}$/u.test(primero) ? `Hola ${primero}, ` : "Hola, ";
}

export function textoSmsCitaAgendada(c: { nombre: string; servicio: string; fechaHora: string | Date }): string {
  const { dia, hora } = diaYHoraDeCita(c.fechaHora);
  return `${saludo(c.nombre)}tu hora en ZPlash quedó agendada: ${c.servicio}, ${dia} a las ${hora}, Prieto Norte 71, Temuco. Pagas en el local. Para cambiarla o cancelarla escríbenos al WhatsApp ${WHATSAPP_LOCAL}.`;
}

export function textoSmsRecordatorioCita(c: { nombre: string; servicio: string; fechaHora: string | Date }): string {
  const { hora } = diaYHoraDeCita(c.fechaHora);
  return `${saludo(c.nombre)}te recordamos tu hora de mañana a las ${hora} en ZPlash para ${c.servicio}, Prieto Norte 71, Temuco. Si no puedes venir, avísanos al WhatsApp ${WHATSAPP_LOCAL}.`;
}

const FORMATO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Día ("YYYY-MM-DD") y minutos desde medianoche, en hora de Chile. */
export function enSantiago(fecha: string | Date): { fecha: string; minutos: number } {
  const partes = FORMATO.formatToParts(new Date(fecha));
  const get = (t: string) => partes.find((p) => p.type === t)!.value;
  return {
    fecha: `${get("year")}-${get("month")}-${get("day")}`,
    minutos: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
  };
}

/** Instante (ISO UTC) de un día + hora de pared en Chile. */
export function isoDesdeSantiago(fecha: string, hora: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const minutos = minutosDesdeMedianoche(hora);
  const tentativo = Date.UTC(y, m - 1, d, 0, minutos);
  const pared = enSantiago(new Date(tentativo));
  const [py, pm, pd] = pared.fecha.split("-").map(Number);
  const desfase = Date.UTC(py, pm - 1, pd, 0, pared.minutos) - tentativo;
  return new Date(tentativo - desfase).toISOString();
}

export function sumarDiasYMD(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Días que se ofrecen, desde hoy (Chile). */
export function diasAgendaWeb(ahora: Date): string[] {
  const hoy = enSantiago(ahora).fecha;
  return Array.from({ length: DIAS_AGENDA_WEB }, (_, i) => sumarDiasYMD(hoy, i));
}

export interface CitaQueOcupa {
  id: string;
  fechaHora: string;
  duracionMinutos: number;
  estado: string;
  creadoEn: string;
}

/** ¿Esta cita le quita el cupo a otra? Las canceladas no; una reserva de pago
 * sin confirmar, solo mientras dura la ventana de pago. */
export function citaOcupaCupo(c: CitaQueOcupa, ahora: Date): boolean {
  if (c.estado === "cancelada") return false;
  if (c.estado === ESTADO_PENDIENTE_PAGO) {
    return ahora.getTime() - new Date(c.creadoEn).getTime() < RESERVA_PAGO_MIN * 60_000;
  }
  return true;
}

/**
 * Horas ("HH:MM") en que cabe un servicio de `duracion` minutos el día
 * `fecha`: dentro del horario semanal, sin bloqueos, sin chocar con otra cita
 * y con la anticipación mínima. `citas` puede traer citas de otros días: se
 * filtran acá.
 */
export function horasLibresDelDia(
  fecha: string,
  duracion: number,
  horarios: Pick<HorarioAgenda, "diaSemana" | "horaInicio" | "horaFin">[],
  bloqueos: Pick<BloqueoAgenda, "fecha" | "todoElDia" | "horaInicio" | "horaFin">[],
  citas: CitaQueOcupa[],
  ahora: Date
): string[] {
  const hoy = enSantiago(ahora);
  if (fecha < hoy.fecha) return [];
  const minimo = fecha === hoy.fecha ? hoy.minutos + ANTICIPACION_WEB_MIN : 0;

  const bloqueosDia = bloqueos.filter((b) => b.fecha === fecha);
  if (bloqueosDia.some((b) => b.todoElDia)) return [];

  const ocupados = citas
    .filter((c) => citaOcupaCupo(c, ahora))
    .map((c) => ({ ...enSantiago(c.fechaHora), duracion: c.duracionMinutos }))
    .filter((c) => c.fecha === fecha)
    .map((c) => [c.minutos, c.minutos + c.duracion] as const);
  const rangosBloqueados = bloqueosDia
    .filter((b) => b.horaInicio && b.horaFin)
    .map((b) => [minutosDesdeMedianoche(b.horaInicio!), minutosDesdeMedianoche(b.horaFin!)] as const);
  const libre = (ini: number, fin: number) =>
    !ocupados.some(([a, b]) => seSuperponen(ini, fin, a, b)) && !rangosBloqueados.some(([a, b]) => seSuperponen(ini, fin, a, b));

  const diaSemana = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  const horas = new Set<number>();
  for (const h of horarios.filter((x) => x.diaSemana === diaSemana)) {
    const fin = minutosDesdeMedianoche(h.horaFin);
    for (let t = minutosDesdeMedianoche(h.horaInicio); t + duracion <= fin; t += PASO_AGENDA_WEB_MIN) {
      if (t >= minimo && libre(t, t + duracion)) horas.add(t);
    }
  }
  return [...horas].sort((a, b) => a - b).map((t) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
}
