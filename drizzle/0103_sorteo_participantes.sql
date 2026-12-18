-- Sorteo de 100 lavados (25-ene-2027): una fila por patente inscrita en
-- zplash.cl/sorteo. Ver sorteoParticipantes en @/db/schema/sorteo. Escrito a
-- mano (drizzle/meta está desincronizado, ver la skill sql-supabase).
CREATE TABLE IF NOT EXISTS "sorteo_participantes" (
	"id" text PRIMARY KEY NOT NULL,
	"sorteo" text NOT NULL,
	"numero" integer NOT NULL,
	"patente" text NOT NULL,
	"cliente_id" text REFERENCES "clientes"("id") ON DELETE SET NULL,
	"nombre" text NOT NULL,
	"email" text NOT NULL,
	"telefono" text NOT NULL,
	"ficha" text NOT NULL,
	"cupon_codigo" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"ganador_en" timestamp with time zone
);
CREATE UNIQUE INDEX IF NOT EXISTS "sorteo_participantes_patente_unique" ON "sorteo_participantes" USING btree ("sorteo", "patente");
CREATE UNIQUE INDEX IF NOT EXISTS "sorteo_participantes_email_unique" ON "sorteo_participantes" USING btree ("sorteo", lower("email"));
CREATE UNIQUE INDEX IF NOT EXISTS "sorteo_participantes_numero_unique" ON "sorteo_participantes" USING btree ("sorteo", "numero");
-- Sin políticas, como el resto: se lee y escribe solo por DATABASE_URL.
ALTER TABLE "sorteo_participantes" ENABLE ROW LEVEL SECURITY;
