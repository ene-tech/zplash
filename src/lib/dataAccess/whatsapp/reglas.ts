import "server-only";

import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { reglasWhatsapp } from "@/db/schema";
import type { AccionReglaWhatsapp, CanalReglaWhatsapp, ReglaWhatsapp, TipoEventoReglaWhatsapp } from "@/types";
import { upsertRows } from "../shared";

/**
 * Columnas a leer de `reglas_whatsapp`, con la de la migración 0104
 * (condicion_solo_si_upgrade_disponible) sacada del row completo como jsonb en
 * vez de nombrada: si la columna todavía no está en la base, `->>` devuelve
 * null (= false) en lugar de reventar la consulta entera.
 *
 * Importa porque por acá pasan TODAS las lecturas de reglas: un deploy antes de
 * pegar el SQL dejaría a listarReglasWhatsappActivas tirando error y, como los
 * crons lo atrapan y siguen, ningún SMS ni correo automático saldría sin que
 * nada avise (mismo tipo de silencio que documenta loadAll con safe()).
 */
export const columnasReglaWhatsapp = (() => {
  const { condicionSoloSiUpgradeDisponible: _migracion0104, ...resto } = getTableColumns(reglasWhatsapp);
  return {
    ...resto,
    condicionSoloSiUpgradeDisponible: sql<
      boolean | null
    >`(to_jsonb(${reglasWhatsapp}) ->> 'condicion_solo_si_upgrade_disponible')::boolean`,
  };
})();

type ReglaWhatsappRow = Omit<typeof reglasWhatsapp.$inferSelect, "condicionSoloSiUpgradeDisponible"> & {
  condicionSoloSiUpgradeDisponible: boolean | null;
};

function reglaWhatsappToRow(r: ReglaWhatsapp): typeof reglasWhatsapp.$inferInsert {
  return {
    id: r.id,
    nombre: r.nombre,
    activa: r.activa,
    tipoEvento: r.tipoEvento,
    condicionTipoVenta: r.condicionTipoVenta || null,
    condicionPlanes: r.condicionPlanes?.length ? r.condicionPlanes : null,
    condicionExcluirConCupon: r.condicionExcluirConCupon || false,
    condicionSoloSiUpgradeDisponible: r.condicionSoloSiUpgradeDisponible || false,
    condicionDiasAntesVencimiento: r.condicionDiasAntesVencimiento ?? null,
    condicionPasadasMin: r.condicionPasadasMin ?? null,
    condicionPasadasMax: r.condicionPasadasMax ?? null,
    delayDias: r.delayDias || 0,
    delayMinutos: r.delayMinutos || null,
    accion: r.accion,
    cuponEsPorcentaje: r.cuponEsPorcentaje || false,
    cuponValor: r.cuponValor ?? null,
    cuponValidezDias: r.cuponValidezDias ?? null,
    plantillaWhatsappId: r.plantillaWhatsappId,
    canal: r.canal || "whatsapp",
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor || null,
  };
}

export function reglaWhatsappFromRow(r: ReglaWhatsappRow): ReglaWhatsapp {
  return {
    id: r.id,
    nombre: r.nombre,
    activa: r.activa,
    tipoEvento: r.tipoEvento as TipoEventoReglaWhatsapp,
    condicionTipoVenta: r.condicionTipoVenta || undefined,
    condicionPlanes: r.condicionPlanes?.length ? r.condicionPlanes : undefined,
    condicionExcluirConCupon: r.condicionExcluirConCupon || undefined,
    condicionSoloSiUpgradeDisponible: r.condicionSoloSiUpgradeDisponible || undefined,
    condicionDiasAntesVencimiento: r.condicionDiasAntesVencimiento ?? undefined,
    condicionPasadasMin: r.condicionPasadasMin ?? undefined,
    condicionPasadasMax: r.condicionPasadasMax ?? undefined,
    delayDias: r.delayDias || 0,
    delayMinutos: r.delayMinutos || undefined,
    accion: r.accion as AccionReglaWhatsapp,
    cuponEsPorcentaje: r.cuponEsPorcentaje || false,
    cuponValor: r.cuponValor ?? undefined,
    cuponValidezDias: r.cuponValidezDias ?? undefined,
    plantillaWhatsappId: r.plantillaWhatsappId,
    canal: (r.canal || "whatsapp") as CanalReglaWhatsapp,
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor || undefined,
  };
}

export async function upsertReglasWhatsapp(rows: ReglaWhatsapp[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    await upsertRows(reglasWhatsapp, reglasWhatsapp.id, rows.map(reglaWhatsappToRow));
    return true;
  } catch (error) {
    console.error("Error guardando reglas de WhatsApp", error);
    return false;
  }
}

export async function deleteReglasWhatsapp(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    await getDb().delete(reglasWhatsapp).where(inArray(reglasWhatsapp.id, ids));
    return true;
  } catch (error) {
    console.error("Error eliminando reglas de WhatsApp", error);
    return false;
  }
}

export async function listarReglasWhatsappActivas(tipoEvento: TipoEventoReglaWhatsapp): Promise<ReglaWhatsapp[]> {
  const rows = await getDb()
    .select(columnasReglaWhatsapp)
    .from(reglasWhatsapp)
    .where(and(eq(reglasWhatsapp.activa, true), eq(reglasWhatsapp.tipoEvento, tipoEvento)));
  return rows.map(reglaWhatsappFromRow);
}

export async function obtenerReglaWhatsapp(id: string): Promise<ReglaWhatsapp | null> {
  const [row] = await getDb().select(columnasReglaWhatsapp).from(reglasWhatsapp).where(eq(reglasWhatsapp.id, id)).limit(1);
  return row ? reglaWhatsappFromRow(row) : null;
}
