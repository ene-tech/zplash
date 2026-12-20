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

/**
 * El plan a medio cerrar de una patente, para que el mesón se lo avise al
 * operador (ver OperadorFoundOfertas). Quien llama descarta al que tiene el
 * plan vigente: ese ya terminó por otro lado.
 *
 * "pendiente_solo_tarjeta" queda fuera: guardaba una tarjeta, no contrataba un
 * plan. Si esa inscripción falla, la fila queda "cancelada" igual que la de un
 * plan y cae en "no_resulto": por eso ese aviso habla de la tarjeta y no de un
 * plan que haya pedido. La "activa" no se filtra por `proximoCobro`: queda en
 * null justo cuando el cron deja de reintentar (ver cortarReintentoAutomatico).
 */
export function planAMedias(
  s: {
    estado: string;
    plan: string | null;
    tbkUser: string | null;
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
  // Cancelada que nunca llegó a tener tarjeta = la inscripción falló (ver
  // inscripcionFallida en /inscripcion/retorno). Con tarjeta, es una baja.
  else if (s.estado === "cancelada" && !s.tbkUser) res = { motivo: "no_resulto", plan, fecha: intento };
  else if (s.estado === "activa" && ultimoCobro?.estado === "rechazada")
    res = { motivo: "cobro_rechazado", plan, fecha: ultimoCobro.fecha };
  if (!res) return null;
  return ahora.getTime() - new Date(res.fecha).getTime() <= DIAS_PLAN_A_MEDIAS * 86_400_000 ? res : null;
}

