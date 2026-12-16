import "server-only";

import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { cambiosBoletaFactura } from "@/db/schema";
import type { CambioBoletaFactura } from "@/types";

type Row = typeof cambiosBoletaFactura.$inferSelect;

function rowToCambio(r: Row): CambioBoletaFactura {
  return {
    id: r.id,
    boletaFolio: r.boletaFolio,
    boletaFecha: r.boletaFecha,
    monto: r.monto,
    rut: r.rut,
    razonSocial: r.razonSocial,
    giro: r.giro,
    direccion: r.direccion,
    comuna: r.comuna ?? undefined,
    ciudad: r.ciudad ?? undefined,
    email: r.email ?? undefined,
    notaCreditoFolio: r.notaCreditoFolio ?? undefined,
    facturaFolio: r.facturaFolio ?? undefined,
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor ?? undefined,
  };
}

export async function listarCambiosBoletaFactura(): Promise<CambioBoletaFactura[]> {
  return (await getDb().select().from(cambiosBoletaFactura).orderBy(desc(cambiosBoletaFactura.creadoEn))).map(rowToCambio);
}

export async function obtenerCambioBoletaFactura(id: string): Promise<CambioBoletaFactura | null> {
  const [r] = await getDb().select().from(cambiosBoletaFactura).where(eq(cambiosBoletaFactura.id, id));
  return r ? rowToCambio(r) : null;
}

/** Registra el cambio con la nota de crédito ya reservada (folio 0). false si
 * esa boleta ya tiene un cambio: dos clics no la anulan dos veces ante el SII. */
export async function reservarCambioBoletaFactura(c: CambioBoletaFactura): Promise<boolean> {
  const filas = await getDb()
    .insert(cambiosBoletaFactura)
    .values({
      id: c.id,
      boletaFolio: c.boletaFolio,
      boletaFecha: c.boletaFecha,
      monto: c.monto,
      rut: c.rut,
      razonSocial: c.razonSocial,
      giro: c.giro,
      direccion: c.direccion,
      comuna: c.comuna || null,
      ciudad: c.ciudad || null,
      email: c.email || null,
      notaCreditoFolio: 0,
      creadoEn: c.creadoEn,
      creadoPor: c.creadoPor || null,
    })
    .onConflictDoNothing()
    .returning({ id: cambiosBoletaFactura.id });
  return filas.length > 0;
}

/** La nota de crédito no salió (rechazo): se borra el registro para poder corregir y reintentar. */
export async function borrarCambioBoletaFactura(id: string): Promise<void> {
  await getDb().delete(cambiosBoletaFactura).where(eq(cambiosBoletaFactura.id, id));
}

/** Reserva la factura (folio 0) solo si la nota ya salió y la factura no está emitida ni en curso. */
export async function reservarFacturaDeCambio(id: string): Promise<boolean> {
  const filas = await getDb()
    .update(cambiosBoletaFactura)
    .set({ facturaFolio: 0 })
    .where(and(eq(cambiosBoletaFactura.id, id), gt(cambiosBoletaFactura.notaCreditoFolio, 0), isNull(cambiosBoletaFactura.facturaFolio)))
    .returning({ id: cambiosBoletaFactura.id });
  return filas.length > 0;
}

export async function marcarFoliosCambio(id: string, folios: { notaCreditoFolio?: number | null; facturaFolio?: number | null }): Promise<boolean> {
  try {
    await getDb().update(cambiosBoletaFactura).set(folios).where(eq(cambiosBoletaFactura.id, id));
    return true;
  } catch (error) {
    console.error("Error guardando folios del cambio de boleta", id, error);
    return false;
  }
}

/** Corrige los datos de la empresa antes de reintentar la factura. */
export async function actualizarReceptorCambio(
  id: string,
  r: Pick<CambioBoletaFactura, "rut" | "razonSocial" | "giro" | "direccion" | "comuna" | "ciudad" | "email">,
): Promise<void> {
  await getDb()
    .update(cambiosBoletaFactura)
    .set({ rut: r.rut, razonSocial: r.razonSocial, giro: r.giro, direccion: r.direccion, comuna: r.comuna || null, ciudad: r.ciudad || null, email: r.email || null })
    .where(eq(cambiosBoletaFactura.id, id));
}
