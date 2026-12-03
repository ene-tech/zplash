import type { AppData } from "@/types";

/**
 * Hasta dónde atrás llega el historial que hay en memoria:
 * `undefined` = todavía no llegó ninguna oleada, `null` = está todo,
 * "YYYY-MM-DD" = desde ese día (ver loadHistorial y asegurarHistorial).
 */
export type HistorialDesde = string | null | undefined;

/** true si el historial en memoria ya cubre lo que una pantalla pide
 * (`pedido` = null significa "todo"). Es el corte que decide si hay que ir a
 * la base o no, y también el que gatea las pantallas mientras se trae. */
export function historialCubre(actual: HistorialDesde, pedido: string | null): boolean {
  if (actual === null) return true;
  if (actual === undefined || pedido === null) return false;
  return pedido >= actual;
}

/** true si ya están en memoria TODAS las ventas e ingresos de un cliente: o
 * porque se trajo su ficha, o porque se trajo el historial completo. */
export function historialClienteCubierto(actual: HistorialDesde, cargados: ReadonlySet<string>, clienteId: string): boolean {
  return actual === null || cargados.has(clienteId);
}

/**
 * Suma al arreglo que ya está en memoria las filas que llegaron de la base,
 * sin pisar las que ya estaban y devolviendo el MISMO arreglo si no hay nada
 * nuevo.
 *
 * Las dos cosas importan. No pisar: la fila local puede ser más nueva que la
 * de la base (un commit recién aplicado), y además commit() detecta qué
 * guardar comparando referencias (ver diffPorId), así que reemplazar un objeto
 * por otro idéntico haría reescribir filas que nadie tocó. Devolver el mismo
 * arreglo: así los useMemo que dependen de `data.ventas` no se invalidan
 * cuando la consulta no trajo novedades.
 *
 * Se reordena por fecha descendente porque varias pantallas asumen ese orden
 * (ver DevolucionPosModal, que muestra las últimas 200 ventas).
 */
export function fundirPorId<T extends { id: string }>(actual: T[], nuevos: T[], fecha: (x: T) => string): T[] {
  if (!nuevos.length) return actual;
  const porId = new Map(actual.map((x) => [x.id, x]));
  let agregadas = 0;
  for (const n of nuevos) {
    if (porId.has(n.id)) continue;
    porId.set(n.id, n);
    agregadas++;
  }
  if (!agregadas) return actual;
  return [...porId.values()].sort((a, b) => (fecha(a) < fecha(b) ? 1 : -1));
}

/** El patch de AppData que deja en memoria un historial recién traído de la
 * base, fundido con lo que ya había (ver fundirPorId). */
export function patchHistorial(
  actual: AppData,
  traido: Partial<Pick<AppData, "ventas" | "ingresos" | "movimientosContables" | "cupones">>
): Partial<AppData> {
  const patch: Partial<AppData> = {};
  if (traido.ventas) patch.ventas = fundirPorId(actual.ventas, traido.ventas, (v) => v.fecha);
  if (traido.ingresos) patch.ingresos = fundirPorId(actual.ingresos, traido.ingresos, (i) => i.fecha);
  if (traido.movimientosContables) {
    patch.movimientosContables = fundirPorId(actual.movimientosContables, traido.movimientosContables, (m) => m.fecha);
  }
  if (traido.cupones) patch.cupones = fundirPorId(actual.cupones, traido.cupones, (c) => c.creadoEn);
  return patch;
}
