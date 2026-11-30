import type { Cupon, Venta } from "@/types";

/** Desglose de lo que pagó una venta: precio de lista, descuento y total.
 *
 * `venta.precio` ya viene con el descuento restado (es lo que entró a caja),
 * así que el precio de lista se reconstruye sumando el descuento del cupón que
 * quedó anotado en `cuponCodigo`. Se reconstruye en vez de leer la lista de
 * precios de hoy porque los precios cambian: lo que importa es el de ese día.
 *
 * Si la venta no tiene cupón, o el cupón no está entre los cargados, o es un
 * vale (lavado gratis, no un monto), descuento queda en 0 y `cuponSinMonto`
 * avisa que hubo código pero no se pudo cuantificar. */
export type DesgloseVenta = {
  precioLista: number;
  descuento: number;
  total: number;
  cuponCodigo?: string;
  cuponNombre?: string;
  cuponSinMonto: boolean;
};

export function desgloseVenta(
  venta: Pick<Venta, "precio" | "cuponCodigo">,
  cuponesPorCodigo: Map<string, Pick<Cupon, "tipo" | "valor" | "esPorcentaje" | "nombreLote">>
): DesgloseVenta {
  const total = venta.precio || 0;
  const codigo = venta.cuponCodigo?.trim() || undefined;
  if (!codigo) return { precioLista: total, descuento: 0, total, cuponSinMonto: false };

  const cupon = cuponesPorCodigo.get(codigo.toUpperCase());
  if (!cupon || cupon.tipo !== "descuento" || !(cupon.valor > 0)) {
    return { precioLista: total, descuento: 0, total, cuponCodigo: codigo, cuponNombre: cupon?.nombreLote, cuponSinMonto: true };
  }

  let descuento: number;
  if (cupon.esPorcentaje) {
    // total = lista × (1 − %): se despeja la lista. Con 100% no hay cómo.
    if (cupon.valor >= 100) {
      return { precioLista: total, descuento: 0, total, cuponCodigo: codigo, cuponNombre: cupon.nombreLote, cuponSinMonto: true };
    }
    const lista = Math.round(total / (1 - cupon.valor / 100));
    descuento = lista - total;
  } else {
    descuento = cupon.valor;
  }
  return { precioLista: total + descuento, descuento, total, cuponCodigo: codigo, cuponNombre: cupon.nombreLote, cuponSinMonto: false };
}

/** Índice código → cupón para no recorrer la lista entera por cada fila. */
export function indexarCuponesPorCodigo<T extends Pick<Cupon, "codigo">>(cupones: T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const c of cupones) if (c.codigo) m.set(c.codigo.trim().toUpperCase(), c);
  return m;
}
