import { boolean, numeric, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./shared";

// Caja chica: un fondo fijo en efectivo asignado a una persona (responsable),
// con el que paga gastos menores. Las facturas de compra que se pagan con
// ella quedan ligadas por documentos_compra.caja_chica_id (ver la pestaña
// Contabilidad → Caja chica).
export const cajasChicas = pgTable("cajas_chicas", {
  id: text("id").primaryKey(),
  nombre: text("nombre").notNull(),
  responsable: text("responsable").notNull(),
  montoFondo: numeric("monto_fondo", { mode: "number" }).notNull().default(0),
  activa: boolean("activa").notNull().default(true),
  creadoEn: timestamptz("creado_en").notNull().defaultNow(),
  creadoPor: text("creado_por"),
});
