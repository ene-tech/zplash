import type { Cliente, Ingreso, Precios } from "@/types";
import { sigueVigenteHoy } from "./clientes";
import { finDelDiaSantiago } from "./fechas";
import { inicioProximoPeriodoPlan, visitasPeriodoPlan } from "./ingresos";
import { pasesIncluidos, planVigente, precioLavadoAdicional } from "./precios";

/** Nombre del lote del ticket: un lavado para la patente, aparte del plan. */
export const LOTE_LAVADO_ADICIONAL = "Lavado adicional";

/**
 * Lavado adicional en Mi Cuenta (dic-2026): el que ya usó todos los lavados de
 * su plan en este período puede comprar uno más al precio de
 * LAVADO_ADICIONAL_KEY, el mismo que cobra el mesón. Queda como un ticket para
 * su patente, válido hasta el último día del período (incluido): en el local
 * entra con solo decir la patente (ver ticketsVigentesDePatente).
 *
 * null = no corresponde: sin plan vigente, plan sin tope (el ilimitado viejo)
 * o todavía le quedan lavados. El precio es el del mesón: en $0 cae a
 * PRECIO_LAVADO_ADICIONAL igual que allá (ver precioLavadoAdicional).
 */
export function ofertaLavadoAdicional(
  cliente: Pick<Cliente, "id" | "plan" | "ilimitadoHasta" | "fechaContratacion" | "vencimiento">,
  ingresos: Ingreso[],
  precios: Precios
): { precio: number; vence: string } | null {
  if (!sigueVigenteHoy(cliente.vencimiento)) return null;
  const incluidos = pasesIncluidos(planVigente(cliente));
  if (incluidos === null || visitasPeriodoPlan(ingresos, cliente) < incluidos) return null;
  const precio = precioLavadoAdicional(precios);
  if (!(precio > 0)) return null;
  return { precio, vence: venceLavadoAdicional(cliente) };
}

/** Fin del último día del período del plan: el instante anterior a que se le
 * repongan los lavados. */
export function venceLavadoAdicional(cliente: Pick<Cliente, "fechaContratacion" | "vencimiento">): string {
  const fin = finDelDiaSantiago(new Date(inicioProximoPeriodoPlan(cliente).getTime() - 1));
  // Por si el período ya cambió entre el pago y su aplicación: nunca vencido.
  const hoy = finDelDiaSantiago(new Date());
  return fin > hoy ? fin : hoy;
}
