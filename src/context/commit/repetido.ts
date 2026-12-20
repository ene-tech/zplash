import { normPlate } from "@/lib/helpers";
import type { AppData, Ingreso, Venta } from "@/types";
import { diffPorId } from "./shared";

/** El mismo auto no alcanza a pasar dos veces, ni a comprar dos veces lo mismo,
 * en este rato: es el segundo toque del botón en un celular lento. */
const SEGUNDOS_REPETIDO = 20;

function nuevos<T extends { id: string }>(antes: T[], despues: T[] | undefined): T[] {
  if (!despues) return [];
  const ids = new Set(antes.map((x) => x.id));
  return diffPorId(antes, despues).cambiados.filter((x) => !ids.has(x.id));
}

/** Ids de las pasadas y ventas que este guardado agrega. */
export const idsNuevos = (previo: AppData, patch: Partial<AppData>): string[] =>
  [...nuevos(previo.ingresos, patch.ingresos), ...nuevos(previo.ventas, patch.ventas)].map((x) => x.id);

/** Si todo lo nuevo de este guardado (pasadas y ventas) ya se registró hace
 * segundos para la misma patente, los ids de esos registros; si no, null. Con
 * algo distinto —cobrar el lavado de una pasada recién marcada, canjear un
 * lavado web— no es repetido: eso no se puede perder. El código del ticket no
 * cuenta como distinto: el segundo toque toma el ticket siguiente. */
export function gemelosDe(previo: AppData, patch: Partial<AppData>): string[] | null {
  const ingresos = nuevos(previo.ingresos, patch.ingresos);
  const ventas = nuevos(previo.ventas, patch.ventas);
  if (!ingresos.length && !ventas.length) return null;

  const cerca = (a: Ingreso | Venta, b: Ingreso | Venta) =>
    !!normPlate(a.patente) &&
    normPlate(a.patente) === normPlate(b.patente) &&
    Math.abs(new Date(a.fecha).getTime() - new Date(b.fecha).getTime()) < SEGUNDOS_REPETIDO * 1000;
  const ids = [
    ...ingresos.map(
      (i) => previo.ingresos.find((p) => cerca(i, p) && p.glosa === i.glosa && !!p.viaCupon === !!i.viaCupon && !!p.esGarantia === !!i.esGarantia)?.id
    ),
    ...ventas.map((v) => previo.ventas.find((p) => cerca(v, p) && p.tipo === v.tipo && p.precio === v.precio && p.citaId === v.citaId)?.id),
  ];
  return ids.every((id): id is string => !!id) ? ids : null;
}
