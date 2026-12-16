import { integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { timestamptz } from "./shared";

// Cambio de boleta a factura (Contabilidad → Notas de crédito). La boleta la
// emitió el POS, fuera de la app: su folio, fecha y monto se escriben a mano.
// Se anula con una nota de crédito (61) que la referencia y se emite una
// factura (33) por el mismo monto. Folios: null = no emitido, 0 = se mandó al
// SII sin respuesta (revisar en SimpleFactura antes de reintentar).
export const cambiosBoletaFactura = pgTable(
  "cambios_boleta_factura",
  {
    id: text("id").primaryKey(),
    boletaFolio: integer("boleta_folio").notNull(),
    boletaFecha: text("boleta_fecha").notNull(), // YYYY-MM-DD
    monto: integer("monto").notNull(),
    rut: text("rut").notNull(),
    razonSocial: text("razon_social").notNull(),
    giro: text("giro").notNull(),
    direccion: text("direccion").notNull(),
    comuna: text("comuna"),
    ciudad: text("ciudad"),
    email: text("email"),
    notaCreditoFolio: integer("nota_credito_folio"),
    facturaFolio: integer("factura_folio"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
    creadoPor: text("creado_por"),
  },
  // Una boleta se cambia una sola vez: el insert es la reserva.
  (t) => [uniqueIndex("cambios_boleta_factura_boleta_idx").on(t.boletaFolio)],
);
