import { index, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./shared";

// Timbre por QR (dic-2026): un cliente con un problema escanea el QR de su
// zona (ver @/lib/timbre/zonas) y aprieta "Llamar a un operador"; el mesón
// suena hasta que alguien marca el llamado como atendido. Patente y mensaje
// son opcionales a propósito: un toque y suena.
export const llamadosTimbre = pgTable(
  "llamados_timbre",
  {
    id: text("id").primaryKey(),
    zona: text("zona").notNull(),
    patente: text("patente"),
    mensaje: text("mensaje"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
    atendidoEn: timestamptz("atendido_en"),
    // Nombre del perfil que lo marcó atendido (texto, no FK: queda aunque se borre el perfil).
    atendidoPor: text("atendido_por"),
  },
  (t) => [index("llamados_timbre_pendientes_idx").on(t.atendidoEn, t.creadoEn)]
);
