// Tarjeta de fidelidad de la app (dic-2026): un sello por cada pasada por el
// túnel, 10 sellos por tarjeta, por cuenta (todas las patentes del correo). La
// primera tarjeta del cliente nuevo se entrega con 2 sellos puestos; la del
// antiguo parte en 0 (ver sellosDePartida). Cada tarjeta completa emite un
// ticket por un lavado gratis (ver @/lib/regaloFidelidad), para cualquier auto.
// Hasta el 20-dic-2026 servía también para un producto de la tienda.

import { diaCaja } from "./fechas";

export const SELLOS_POR_TARJETA = 10;

/** Sellos con que parte la primera tarjeta de un cliente nuevo. Del 20 al
 * 22-dic-2026 se los llevaban todos; desde el 23-dic-2026 (pedido del dueño)
 * solo el que nunca había pasado por el túnel. */
export const SELLOS_DE_PARTIDA = 2;

/** Primer día (Chile) que suma sellos: las pasadas de antes no cuentan. */
export const FIDELIDAD_DESDE = "2026-12-19";

/** Nombre con que el cliente y el mesón ven el ticket de regalo. */
export const LOTE_REGALO_FIDELIDAD = "Tarjeta de fidelidad";

/** El id del ticket de regalo: este prefijo y el lavado que llenó la tarjeta.
 * Es lo que lo distingue (y no el nombre, que el comprador de un Pack de
 * Tickets elige a su gusto). */
export const PREFIJO_ID_REGALO = "fidelidad-";

export const DIAS_REGALO_FIDELIDAD = 30;

export function esRegaloFidelidad(c: { id?: string }): boolean {
  return !!c.id?.startsWith(PREFIJO_ID_REGALO);
}

export type Pasada = { fecha: string; esGarantia?: boolean | null; citaId?: string | null };

/** La garantía no suma (es repetir el mismo lavado), ni el ingreso de una cita
 * de servicio adicional (no es una pasada por el túnel). También la usa la
 * categoría (ver ./niveles). */
export const cuentaComoPasada = (i: Pasada) => !i.esGarantia && !i.citaId;

const daSello = (i: Pasada) => cuentaComoPasada(i) && diaCaja(i.fecha) >= FIDELIDAD_DESDE;

/** 2 para el cliente nuevo, 0 para el antiguo. Antiguo es la cuenta con alguna
 * pasada antes de que partiera la tarjeta (FIDELIDAD_DESDE): así no cambia de
 * bando al volver a lavar. `ingresos` tiene que traer el historial completo de
 * la cuenta, no solo lo que da sellos. */
export function sellosDePartida(ingresos: readonly Pasada[]): number {
  const antiguo = ingresos.some((i) => cuentaComoPasada(i) && diaCaja(i.fecha) < FIDELIDAD_DESDE);
  return antiguo ? 0 : SELLOS_DE_PARTIDA;
}

export interface TarjetaFidelidad {
  /** Sellos marcados en la tarjeta actual, 0..10. */
  sellos: number;
  /** Tarjetas completadas, contando la actual si está llena. */
  completas: number;
}

/** La tarjeta llena se queda en 10 hasta el lavado siguiente, que abre otra. */
export function tarjetaFidelidad(ingresos: readonly Pasada[]): TarjetaFidelidad {
  const total = sellosDePartida(ingresos) + ingresos.filter(daSello).length;
  const resto = total % SELLOS_POR_TARJETA;
  return {
    sellos: total > 0 && resto === 0 ? SELLOS_POR_TARJETA : resto,
    completas: Math.floor(total / SELLOS_POR_TARJETA),
  };
}

/** Ids de los lavados que llenaron cada tarjeta (el 8, el 18… del cliente
 * nuevo, por los sellos de partida; el 10, el 20… del antiguo), del más
 * antiguo al más nuevo: cada regalo queda amarrado al suyo. */
export function cierresFidelidad(ingresos: readonly (Pasada & { id: string })[]): string[] {
  const partida = sellosDePartida(ingresos);
  return ingresos
    .filter(daSello)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime() || (a.id < b.id ? -1 : 1))
    .filter((_, i) => (partida + i + 1) % SELLOS_POR_TARJETA === 0)
    .map((i) => i.id);
}
