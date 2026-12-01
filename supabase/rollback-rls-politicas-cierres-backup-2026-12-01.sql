-- ROLLBACK de rls-politicas-cierres-backup-2026-12-01.sql.
--
-- Usar SOLO si algo se rompe después de habilitar RLS en estas 3 tablas.
-- OJO: deshabilitar RLS vuelve a abrir la tabla a cualquiera que tenga la
-- NEXT_PUBLIC_SUPABASE_ANON_KEY (que es pública, va en el bundle del
-- navegador) vía la API REST de PostgREST -- lectura y escritura -- y el
-- Security Advisor va a volver a marcar ERROR "rls_disabled_in_public".
--
-- No debería hacer falta: la app lee y escribe estas tablas server-side con
-- Drizzle por DATABASE_URL (rol `postgres`, con BYPASSRLS), que no pasa por
-- RLS. Si igual algo falló, lo más probable es que exista un camino por
-- supabase-js/anon que no detectamos; ese camino hay que arreglarlo (pasarlo a
-- Server Action o a service_role), no dejar la tabla abierta.
--
-- Se aplica a mano en el SQL Editor de Supabase (nunca npm run db:migrate).

alter table public.politicas_aceptadas disable row level security;
alter table public.cierres_caja disable row level security;
alter table public._backup_reinscripciones_sept2026 disable row level security;

-- Si se había descomentado el bloque OPCIONAL de revoke en el script original,
-- descomentar también esto para devolver el GRANT ALL por defecto de Supabase:
-- grant all on table public.politicas_aceptadas to anon, authenticated;
-- grant all on table public.cierres_caja to anon, authenticated;
-- grant all on table public._backup_reinscripciones_sept2026 to anon, authenticated;
