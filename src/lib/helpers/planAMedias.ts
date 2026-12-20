import { INSCRIPCION_FALLIDA } from "./oneclick";
import { planDeSuscripcion, type PlanOneclick } from "./precios";

/** Por qué el plan de una patente quedó sin cerrar:
 * - "sin_terminar": fue a Transbank a inscribir su tarjeta y no volvió.
 * - "no_resulto": volvió de Transbank sin la tarjeta inscrita (la rechazaron o
 *   se arrepintió ahí).
 * - "cobro_rechazado": la tarjeta está inscrita, pero el banco rechazó el
 *   último cobro (el primero o una renovación). */
export type MotivoPlanAMedias = "sin_terminar" | "no_resulto" | "cobro_rechazado";

export interface PlanAMedias {
  motivo: MotivoPlanAMedias;
  plan: PlanOneclick;
  /** Fecha del intento (o del cobro rechazado). */
  fecha: string;
}

/** Más atrás que esto el intento ya no dice nada de lo que quiere hoy, y el
 * aviso le saldría al operador en cada visita para siempre. */
export const DIAS_PLAN_A_MEDIAS = 60;

/** Desde acá /inscripcion/retorno deja INSCRIPCION_FALLIDA. Antes, la única
 * pista de una inscripción fallida es una "cancelada" que nunca tuvo tarjeta
 * (sin saber si quería el plan). Se puede borrar a fines de febrero de 2027,
 * cuando todas esas pasen los DIAS_PLAN_A_MEDIAS. */
const CON_MARCA_DESDE = "2026-12-20T12:00:00.000Z";

/**
 * El plan a medio cerrar de una patente, para que el mesón se lo avise al
 * operador (ver OperadorFoundOfertas). Quien llama descarta al que tiene el
 * plan vigente: ese ya terminó por otro lado.
 *
 * "pendiente_solo_tarjeta" queda fuera: guardaba una tarjeta, no contrataba un
 * plan, y si falla lo dice la marca (ver INSCRIPCION_FALLIDA). La "activa" no se filtra por `proximoCobro`: queda en
 * null justo cuando el cron deja de reintentar (ver cortarReintentoAutomatico).
 */
export function planAMedias(
  s: {
    estado: string;
    plan: string | null;
    tbkUser: string | null;
    tokenInscripcion: string | null;
    creadoEn: string;
    actualizadoEn: string | null;
  },
  ultimoCobro: { estado: string; fecha: string } | null | undefined,
  ahora: Date = new Date()
): PlanAMedias | null {
  const plan = planDeSuscripcion(s.plan);
  const intento = s.actualizadoEn ?? s.creadoEn;
  let res: PlanAMedias | null = null;
  if (s.estado === "pendiente") res = { motivo: "sin_terminar", plan, fecha: intento };
  // Suspendida también: el ex cliente conserva ese estado si la tarjeta nueva
  // no pasa (ver conservaTarjetaAlReinscribir).
  else if (
    ((s.estado === "cancelada" || s.estado === "suspendida") && s.tokenInscripcion === INSCRIPCION_FALLIDA.plan) ||
    (s.estado === "cancelada" && !s.tbkUser && !s.tokenInscripcion && new Date(intento) < new Date(CON_MARCA_DESDE))
  )
    res = { motivo: "no_resulto", plan, fecha: intento };
  else if (s.estado === "activa" && ultimoCobro?.estado === "rechazada")
    res = { motivo: "cobro_rechazado", plan, fecha: ultimoCobro.fecha };
  if (!res) return null;
  return ahora.getTime() - new Date(res.fecha).getTime() <= DIAS_PLAN_A_MEDIAS * 86_400_000 ? res : null;
}

