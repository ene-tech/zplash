import { boolean, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./shared";

/**
 * Tickets que un cliente le mandó a otra persona desde Mis tickets ("Regalar /
 * asignar", dic-2026): como regalo o como asignación de flota (el jefe compra
 * y reparte). Al enviarlos, cada ticket pasa al correo del destinatario
 * (cupones.email), así le aparece en su Mi Cuenta; esta fila guarda quién los
 * mandó, el link /regalo/TOKEN con que el destinatario registra su patente y
 * en qué quedó. El comprador puede anular mientras no se registre la patente.
 */
export const enviosTickets = pgTable(
  "envios_tickets",
  {
    id: text("id").primaryKey(),
    // Va en el link del correo y del SMS: aleatorio y largo, nunca el id.
    token: text("token").notNull().unique(),
    compradorEmail: text("comprador_email").notNull(),
    compradorNombre: text("comprador_nombre"),
    destinatarioNombre: text("destinatario_nombre").notNull(),
    destinatarioEmail: text("destinatario_email").notNull(),
    destinatarioTelefono: text("destinatario_telefono").notNull(),
    regalo: boolean("regalo").notNull().default(false),
    cantidad: integer("cantidad").notNull(),
    codigos: jsonb("codigos").$type<string[]>().notNull(),
    patente: text("patente"),
    registradoEn: timestamptz("registrado_en"),
    anuladoEn: timestamptz("anulado_en"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
  },
  (t) => [index("envios_tickets_comprador_idx").on(t.compradorEmail)]
);
