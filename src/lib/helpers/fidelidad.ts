// Tarjeta de fidelidad de la app (dic-2026): un sello por cada pasada por el
// túnel, 12 sellos por tarjeta, por cuenta (todas las patentes del correo).
// Cada tarjeta completa emite un ticket de regalo (ver
// @/lib/regaloFidelidad): vale por un lavado Full Túnel en el mesón o por un
// producto cualquiera en la tienda, lo que se use primero.

import { diaCaja } from "./fechas";

export const SELLOS_POR_TARJETA = 12;

/** Primer día (Chile) que suma sellos: todos parten de cero ese día. */
export const FIDELIDAD_DESDE = "2026-12-19";

/** Nombre con que el cliente y el mesón ven el ticket de regalo. */
export const LOTE_REGALO_FIDELIDAD = "Regalo fidelidad";

/** El id del ticket de regalo: este prefijo y el lavado que llenó la tarjeta.
 * Es lo que lo distingue (y no el nombre, que el comprador de un Pack de
 * Tickets elige a su gusto): es el único ticket que también se acepta en la
 * tienda (ver resolverDescuentoPos). */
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

export interface TarjetaFidelidad {
  /** Sellos marcados en la tarjeta actual, 0..12. */
  sellos: number;
  /** Tarjetas completadas, contando la actual si está llena. */
  completas: number;
}

/** La tarjeta llena se queda en 12 hasta el lavado siguiente, que abre otra. */
export function tarjetaFidelidad(ingresos: readonly Pasada[]): TarjetaFidelidad {
  const total = ingresos.filter(daSello).length;
  const resto = total % SELLOS_POR_TARJETA;
  return {
    sellos: total > 0 && resto === 0 ? SELLOS_POR_TARJETA : resto,
    completas: Math.floor(total / SELLOS_POR_TARJETA),
  };
}

/** Ids de los lavados que llenaron cada tarjeta (el 12, el 24…), del más
 * antiguo al más nuevo: cada regalo queda amarrado al suyo. */
export function cierresFidelidad(ingresos: readonly (Pasada & { id: string })[]): string[] {
  return ingresos
    .filter(daSello)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime() || (a.id < b.id ? -1 : 1))
    .filter((_, i) => (i + 1) % SELLOS_POR_TARJETA === 0)
    .map((i) => i.id);
}
