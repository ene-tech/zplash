-- Caja chica en Contabilidad (dic-2026): fondos fijos asignados a una persona,
-- y la factura de compra que se pagó con uno queda ligada a él. Ver
-- cajasChicas en @/db/schema/cajaChica. Escrito a mano (drizzle/meta está
-- desincronizado, ver la skill sql-supabase). Va ANTES del deploy: la pestaña
-- Facturas de compra lee documentos_compra.caja_chica_id.
CREATE TABLE IF NOT EXISTS "cajas_chicas" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"responsable" text NOT NULL,
	"monto_fondo" numeric DEFAULT 0 NOT NULL,
	"activa" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"creado_por" text
);
-- Sin políticas, como el resto: se lee y escribe solo por DATABASE_URL.
ALTER TABLE "cajas_chicas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documentos_compra" ADD COLUMN IF NOT EXISTS "caja_chica_id" text REFERENCES "cajas_chicas"("id") ON DELETE SET NULL;
