"use server";

import * as dataAccess from "@/lib/dataAccess";
import {
  cambiarBoletaAFactura as cambiar,
  continuarCambioBoletaFactura,
  validarCambioBoleta,
  type DatosCambioBoleta,
  type ReceptorCambio,
  type ResultadoCambioBoleta,
} from "@/lib/facturacion";
import { diaCaja } from "@/lib/helpers";
import { MODULOS_NOTA_CREDITO } from "@/lib/logic/empresas";
import { sesionActual, tieneAlgunModulo } from "@/lib/session";
import type { CambioBoletaFactura } from "@/types";

export type { DatosCambioBoleta, ReceptorCambio, ResultadoCambioBoleta };

// Contabilidad → Notas de crédito. Emitir exige el mismo permiso que anular
// una factura (MODULOS_NOTA_CREDITO); ver la lista también con "contabilidad".

export async function listarCambiosBoletaFactura(): Promise<CambioBoletaFactura[] | null> {
  if (!(await tieneAlgunModulo(["contabilidad", ...MODULOS_NOTA_CREDITO]))) return null;
  return dataAccess.listarCambiosBoletaFactura();
}

/** Anula la boleta con una nota de crédito y emite la factura por el mismo monto. */
export async function cambiarBoletaAFactura(datos: DatosCambioBoleta): Promise<ResultadoCambioBoleta> {
  const sesion = await sesionActual();
  if (!sesion || !sesion.modulos.some((m) => MODULOS_NOTA_CREDITO.includes(m))) return { ok: false, error: "Sin permiso" };
  const v = validarCambioBoleta(datos ?? ({} as DatosCambioBoleta), diaCaja(new Date().toISOString()));
  if (!v.ok) return v;
  return cambiar(v.datos, sesion.nombre);
}

/** Reintenta la factura de un cambio cuya nota de crédito ya salió, con los datos de la empresa corregidos. */
export async function reintentarFacturaCambioBoleta(id: string, receptor: ReceptorCambio): Promise<ResultadoCambioBoleta> {
  if (!(await tieneAlgunModulo(MODULOS_NOTA_CREDITO))) return { ok: false, error: "Sin permiso" };
  return continuarCambioBoletaFactura(String(id ?? ""), receptor ?? ({} as ReceptorCambio));
}
