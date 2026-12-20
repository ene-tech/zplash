import "server-only";

import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { precios, ventas } from "@/db/schema";
import { getConfig } from "@/lib/dataAccess/config";
import { preciosFromRows } from "@/lib/dataAccess/precios";
import { ventaFromRow } from "@/lib/dataAccess/ventas";
import { lavadosUpgradeDeVenta } from "@/lib/helpers";
import type { Cliente, Venta } from "@/types";

/** Cuántos lavados suma HOY el upgrade de esta venta, leído de la base;
 * undefined = ya no lo da (ver lavadosUpgradeDeVenta). Lo comparten el filtro
 * condicionSoloSiUpgradeDisponible (envío inmediato y con espera) y
 * {{lavadosUpgrade}}, para que nunca decidan distinto. */
export async function lavadosUpgradeVigente(cliente: Cliente, venta: Venta | undefined): Promise<number | undefined> {
  if (!venta) return undefined;
  const db = getDb();
  const [filasVentas, filasPrecios, config] = await Promise.all([
    db.select().from(ventas).where(eq(ventas.clienteId, cliente.id)),
    db.select().from(precios),
    getConfig(),
  ]);
  return lavadosUpgradeDeVenta(cliente, filasVentas.map(ventaFromRow), venta, config.horasVentanaUpgradePlan, preciosFromRows(filasPrecios));
}
