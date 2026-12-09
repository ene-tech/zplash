"use server";

import * as dataAccess from "@/lib/dataAccess";
import { sesionActual, tieneModulo } from "@/lib/session";
import type { CajaChica } from "@/types";

// Contabilidad → Caja chica. Todo exige el módulo "contabilidad", igual que
// Facturas de compra (que es donde se carga un gasto contra una caja).

export async function listarCajasChicas(): Promise<CajaChica[] | null> {
  if (!(await tieneModulo("contabilidad"))) return null;
  return dataAccess.listarCajasChicas();
}

/** Crea o edita una caja chica (nombre, responsable, monto del fondo, activa). */
export async function guardarCajaChica(
  c: Pick<CajaChica, "id" | "nombre" | "responsable" | "montoFondo" | "activa">,
): Promise<{ ok: boolean; error?: string }> {
  const sesion = await sesionActual();
  if (!sesion || !sesion.modulos.includes("contabilidad"))
    return { ok: false, error: "Sin permiso" };
  const id = String(c.id ?? "").trim();
  const nombre = String(c.nombre ?? "").trim().slice(0, 80);
  const responsable = String(c.responsable ?? "").trim().slice(0, 80);
  const montoFondo = Math.round(Number(c.montoFondo));
  if (!id || !nombre) return { ok: false, error: "Falta el nombre" };
  if (!responsable) return { ok: false, error: "Falta el responsable" };
  if (!Number.isFinite(montoFondo) || montoFondo < 0)
    return { ok: false, error: "Monto inválido" };
  const previa = await dataAccess.obtenerCajaChica(id);
  const ok = await dataAccess.guardarCajaChica({
    id,
    nombre,
    responsable,
    montoFondo,
    activa: c.activa !== false,
    creadoEn: previa?.creadoEn ?? new Date().toISOString(),
    creadoPor: previa ? previa.creadoPor : sesion.nombre,
  });
  return ok ? { ok } : { ok, error: "No se pudo guardar" };
}
