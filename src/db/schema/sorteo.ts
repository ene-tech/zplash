import { sql } from "drizzle-orm";
import { integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { clientes } from "./clientes";
import { timestamptz } from "./shared";

// Participantes de los sorteos de la web (ver @/lib/sorteo/registro). Una fila
// por patente inscrita en zplash.cl/sorteo. `sorteo` separa una edición de
// la siguiente.
//
// Una vez por patente y una vez por correo en cada sorteo.
//
// nombre/email/telefono son lo que escribió quien se inscribió (para avisarle
// si gana); si la patente o el correo ya eran de un cliente, son los de su
// ficha. `numero` es el número de participación que ve la persona.
export const sorteoParticipantes = pgTable(
  "sorteo_participantes",
  {
    id: text("id").primaryKey(),
    sorteo: text("sorteo").notNull(),
    numero: integer("numero").notNull(),
    patente: text("patente").notNull(),
    clienteId: text("cliente_id").references(() => clientes.id, { onDelete: "set null" }),
    nombre: text("nombre").notNull(),
    email: text("email").notNull(),
    telefono: text("telefono").notNull(),
    // "nueva" (la ficha se creó acá) o "cliente" (ya existía y no se tocó).
    // Hasta el 18-dic-2026, con código: "dueno", "actualizar", "sin_cambios".
    ficha: text("ficha").notNull(),
    // Cupón de primera vez emitido a la patente (solo si nunca había venido).
    cuponCodigo: text("cupon_codigo"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
    ganadorEn: timestamptz("ganador_en"),
    // De dónde vino quien se inscribió (desde el 23-dic-2026): la última marca
    // de campaña de su visita (cookie zp_atrib, ver @/lib/atribucion/visita),
    // la misma con la que se cuentan las ventas web. Todo null = entró sin
    // marca (directo, o antes de que esto existiera). Los anuncios de Meta
    // traen utm_source=meta y el DM del sorteo por Instagram
    // utm_source=instagram (ver @/lib/instagram/linkSorteo).
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    fbclid: text("fbclid"),
  },
  (t) => [
    uniqueIndex("sorteo_participantes_patente_unique").on(t.sorteo, t.patente),
    uniqueIndex("sorteo_participantes_email_unique").on(t.sorteo, sql`lower(${t.email})`),
    uniqueIndex("sorteo_participantes_numero_unique").on(t.sorteo, t.numero),
  ]
);
