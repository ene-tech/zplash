-- Atribución de campaña de las compras web (30-nov-2026).
--
-- Qué hace: crea la tabla donde queda la marca (utm_* , fbclid y, si el
-- visitante aceptó cookies, _fbc/_fbp) de la visita que llegó a pagar.
-- Se une a la venta por venta_id y al cobro de Transbank por buy_order
-- (en Oneclick, buy_order es cobros_oneclick.id del primer cobro, no de
-- las renovaciones del cron).
--
-- Qué NO toca: ninguna tabla ni dato existente. No tiene FK a ventas ni a
-- pagos, para poder crearla sin reescribir esas tablas.
--
-- Va ANTES del deploy. Si no está, el cobro igual funciona y solo se pierde
-- la marca (el código atrapa el error). Idempotente: se puede volver a correr.
--
-- RLS habilitada y SIN policies: la app escribe por DATABASE_URL, que se
-- salta RLS; la anon key pública no ve nada.

create table if not exists atribucion_campana (
  id text primary key,
  venta_id text,
  buy_order text,
  suscripcion_id text,
  toque text not null check (toque in ('primera', 'ultima')),
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  fbclid text,
  fbc text,
  fbp text,
  ruta text,
  capturado_en timestamptz,
  creado_en timestamptz not null default now()
);

create index if not exists atribucion_campana_venta_id_idx on atribucion_campana (venta_id);
create index if not exists atribucion_campana_buy_order_idx on atribucion_campana (buy_order);
create index if not exists atribucion_campana_suscripcion_id_idx on atribucion_campana (suscripcion_id);
create index if not exists atribucion_campana_utm_campaign_idx on atribucion_campana (utm_campaign);

alter table atribucion_campana enable row level security;
revoke all on table atribucion_campana from anon, authenticated;

-- Verificación: debe devolver una fila con rls = true, policies = 0,
-- anon_puede_leer = false.
select
  c.relrowsecurity as rls,
  (select count(*) from pg_policies p where p.tablename = 'atribucion_campana') as policies,
  has_table_privilege('anon', 'public.atribucion_campana', 'select') as anon_puede_leer
from pg_class c
where c.relname = 'atribucion_campana' and c.relnamespace = 'public'::regnamespace;
