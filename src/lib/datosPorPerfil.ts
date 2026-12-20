import type { AppData, Modulo } from "@/types";

/** Módulos cuyas pantallas leen los movimientos contables (Contabilidad,
 * Cierre y arqueo, Estadísticas, la cuenta con la química) o borran ventas
 * ("permisos"): al borrar una venta, su movimiento se borra a partir de la
 * copia en memoria (ver derivarMovimientosDesdeVentas). Al resto del equipo no
 * le llegan: son 17.000 filas que el mesón descargaba sin mostrarlas. */
export const MODULOS_VEN_MOVIMIENTOS: Modulo[] = ["contabilidad", "cierre", "arqueo", "stats", "fabricacion", "permisos"];

/** Tablas reservadas de la carga inicial y los módulos que las muestran. */
const TABLAS_RESERVADAS: {
  tabla: "cartolaMovimientos" | "reglasConciliacion" | "cierresCaja" | "proveedores";
  modulos: Modulo[];
}[] = [
  { tabla: "cartolaMovimientos", modulos: ["contabilidad"] },
  { tabla: "reglasConciliacion", modulos: ["contabilidad"] },
  { tabla: "cierresCaja", modulos: ["cierre", "arqueo", "contabilidad"] },
  { tabla: "proveedores", modulos: ["inventario", "contabilidad", "fabricacion"] },
];

export const tieneAlguno = (modulos: Modulo[], requeridos: Modulo[]) => requeridos.some((m) => modulos.includes(m));

/** Deja en la carga inicial solo lo que el perfil puede ver. Las tablas que no
 * le tocan van vacías y no ausentes, para que pisen lo que dejó en memoria el
 * perfil anterior en el mismo equipo. Contratos y marcas de asistencia: cada
 * uno ve los suyos, salvo quien administra al equipo ("perfiles"). */
export function soloLoDeSusModulos<T extends Partial<AppData>>(datos: T, sesion: { id: string; modulos: Modulo[] }): T {
  const visibles: Partial<AppData> = { ...datos };
  for (const { tabla, modulos } of TABLAS_RESERVADAS) {
    if (!tieneAlguno(sesion.modulos, modulos)) visibles[tabla] = [];
  }
  if (!sesion.modulos.includes("perfiles")) {
    visibles.contratosFuncionario = (datos.contratosFuncionario ?? []).filter((c) => c.id === sesion.id);
    visibles.marcasAsistencia = (datos.marcasAsistencia ?? []).filter((m) => m.perfilId === sesion.id);
  }
  return visibles as T;
}
