import { sql } from "drizzle-orm";
import { integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { clientes } from "./clientes";
import { timestamptz } from "./shared";

// Participantes de los sorteos de la web (ver @/lib/sorteo/registro). Una fila
// por patente inscrita en zplash.cl/sorteo, con el correo confirmado con un
// código de 6 dígitos. `sorteo` separa una edición de la siguiente.
//
// Una vez por patente y una vez por correo en cada sorteo: el correo
// confirmado es lo que impide que una persona se inscriba con 50 patentes
// inventadas para tener más números.
//
// nombre/email/telefono son lo que escribió quien se inscribió (para avisarle
// si gana), aunque la ficha del cliente no se haya tocado (ver `ficha`).
// `email` es siempre el correo confirmado con el código. `numero` es el número
// de participación que ve la persona.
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
    // Cómo quedó la ficha: "nueva" (se creó acá), "dueno" (confirmó el correo
    // de la ficha: se actualizaron nombre y celular), "actualizar" (ficha sin
    // correo ni dueño: se le escribieron los tres datos) o "sin_cambios"
    // (ficha con dueño sin correo: participa, la ficha queda como estaba).
    ficha: text("ficha").notNull(),
    // Cupón de primera vez emitido a la patente (solo si nunca había venido).
    cuponCodigo: text("cupon_codigo"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
    ganadorEn: timestamptz("ganador_en"),
  },
  (t) => [
    uniqueIndex("sorteo_participantes_patente_unique").on(t.sorteo, t.patente),
    uniqueIndex("sorteo_participantes_email_unique").on(t.sorteo, sql`lower(${t.email})`),
    uniqueIndex("sorteo_participantes_numero_unique").on(t.sorteo, t.numero),
  ]
);
