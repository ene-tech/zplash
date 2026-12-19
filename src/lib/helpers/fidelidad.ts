// Tarjeta de fidelidad de la app (dic-2026): un sello por cada pasada por el
// túnel, 10 sellos por tarjeta, por cuenta (todas las patentes del correo). Por ahora solo se muestra: no
// emite ningún premio, y la app no promete uno hasta que el dueño lo defina.

import { diaCaja } from "./fechas";

export const SELLOS_POR_TARJETA = 10;

/** Primer día (Chile) que suma sellos: todos parten de cero ese día. */
export const FIDELIDAD_DESDE = "2026-12-19";

export interface TarjetaFidelidad {
  /** Sellos marcados en la tarjeta actual, 0..10. */
  sellos: number;
  /** Tarjetas de 10 completadas, contando la actual si está llena. */
  completas: number;
}

/** La tarjeta llena se queda en 10 hasta el lavado siguiente, que abre otra.
 * La garantía no suma (es repetir el mismo lavado), ni el
 * ingreso de una cita de servicio adicional (no es una pasada por el túnel). */
export function tarjetaFidelidad(ingresos: readonly { fecha: string; esGarantia?: boolean; citaId?: string }[]): TarjetaFidelidad {
  const total = ingresos.filter((i) => !i.esGarantia && !i.citaId && diaCaja(i.fecha) >= FIDELIDAD_DESDE).length;
  const resto = total % SELLOS_POR_TARJETA;
  return {
    sellos: total > 0 && resto === 0 ? SELLOS_POR_TARJETA : resto,
    completas: Math.floor(total / SELLOS_POR_TARJETA),
  };
}
