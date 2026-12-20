-- Chats de WhatsApp que el bot le pasó al equipo: sirve para insistirle a
-- Gerencia si nadie contesta. Ver derivacionesWhatsapp en
-- @/db/schema/whatsapp. Escrito a mano (drizzle/meta está desincronizado, ver
-- la skill sql-supabase).
CREATE TABLE IF NOT EXISTS "derivaciones_whatsapp" (
	"id" text PRIMARY KEY NOT NULL,
	"conversacion_id" text NOT NULL REFERENCES "conversaciones_whatsapp"("id") ON DELETE CASCADE,
	"motivo" text NOT NULL,
	"recordatorios" integer DEFAULT 0 NOT NULL,
	"ultimo_aviso_en" timestamp with time zone DEFAULT now() NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "derivaciones_whatsapp_conversacion_idx" ON "derivaciones_whatsapp" USING btree ("conversacion_id", "creado_en");
CREATE INDEX IF NOT EXISTS "derivaciones_whatsapp_creado_en_idx" ON "derivaciones_whatsapp" USING btree ("creado_en");
-- Sin políticas, como el resto: se lee y escribe solo por DATABASE_URL.
ALTER TABLE "derivaciones_whatsapp" ENABLE ROW LEVEL SECURITY;
