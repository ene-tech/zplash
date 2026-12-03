import { PLAN_X3, PLAN_X5, type PlanOneclick, precioConHeredado } from "@/lib/helpers";
import type { PreciosPublicos } from "@/components/cliente/types";
import type { EstadoPlan } from "./usePagarForm";

// Plan con que parte elegido el checkout: el X3 si lo pide el link
// (?item=plan_x3) o si la patente ya lo tiene; si no, el X5 de siempre.
export function planDePartida(item: string | null, resultado: EstadoPlan | null): PlanOneclick {
  return item === "plan_x3" || resultado?.plan === PLAN_X3 ? PLAN_X3 : PLAN_X5;
}

// Lo que va a cobrar la tarjeta por el plan elegido: el primer cobro y el
// mensual de después. Sin resultado (patente sin buscar) son los de lista.
export function precioDelPlan(precios: PreciosPublicos, resultado: EstadoPlan | null, plan: PlanOneclick) {
  const esX3 = plan === PLAN_X3;
  // Un cliente con precio heredado (ver precioConHeredado) renueva a ese
  // valor. Sin heredado es el precio público de la renovación automática.
  // El heredado es del X5: el X3 se cobra siempre a su precio (ver
  // cobrarSuscripcion).
  const mensual = esX3
    ? (precios.planX3Oneclick?.precio ?? 0)
    : resultado
      ? precioConHeredado(precios.planOneclick.precio, resultado)
      : precios.planOneclick.precio;
  // Cuando el primer cobro sale más barato que el mensual —promoción de
  // reactivación, cupón de descuento de la patente, o las dos— la
  // inscripción de tarjeta cobra ese precio y no el mensual (ver
  // precioPrimerCobroAuto): se anuncian los dos, el de ahora y el de después.
  // El X3 no tiene promoción de reactivación, solo el cupón.
  const primerCobro = esX3 ? resultado?.precioPrimerCobroX3 : resultado?.precioPrimerCobroAuto;
  return {
    mensual,
    ahora: primerCobro ?? mensual,
    promoPrimerMes: primerCobro !== undefined,
    descuentoCupon: esX3 ? (primerCobro !== undefined ? mensual - primerCobro : 0) : (resultado?.descuentoCupon ?? 0),
  };
}
