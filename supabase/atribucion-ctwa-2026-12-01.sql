-- Atribución de los anuncios Click-to-WhatsApp de Meta (1-dic-2026).
--
-- Qué hace: agrega las columnas donde queda la marca del anuncio por el que
-- alguien escribió por WhatsApp, para que no se pierda en la conversación:
--   * clientes.meta_source_id / meta_ctwa_clid / meta_atribuido_en — el
--     anuncio y el clic que trajeron a ESTE cliente, copiados una sola vez
--     (el primer toque gana, ver patchAtribucionCliente en
--     @/lib/atribucion/ctwa).
--   * ventas.meta_source_id / meta_ctwa_clid — la PRIMERA venta de ese
--     cliente después del clic, que es la que se le cuenta al anuncio.
--   * atribucion_campana.ctwa_clid — el id del clic, que es lo que Meta pide
--     para unir la compra con el anuncio en su Conversions API.
--
-- Qué NO toca: ningún dato existente. No borra ni reescribe nada, no agrega
-- FK, no cambia defaults ni constraints. Las conversaciones (anuncio_origen)
-- quedan igual: esto solo agrega dónde copiar lo que ya está ahí. Las ventas y
-- los clientes de antes quedan con las columnas en NULL — para rellenarlos hay
-- un script aparte y opcional (supabase/atribucion-ctwa-backfill-2026-12-01.sql).
--
-- clientes.origen pasa a aceptar un tercer valor, 'META_WHATSAPP' (el cliente
-- llegó por un anuncio de WhatsApp). NO hace falta tocar ningún constraint:
-- la columna es text sin check en la base, el "enum" vive solo en TypeScript.
-- Para lo operativo (renovación, ofertas del mesón, segmentos del recorrido)
-- META_WHATSAPP se comporta igual que LOCAL: no tiene renovación automática web.
--
-- OBLIGATORIO y ANTES del deploy. No es opcional: src/db/schema/clientes.ts y
-- ventas.ts ya declaran estas columnas, y cada db.select().from(clientes) o
-- .from(ventas) las pide por nombre (loadAll, la ficha del cliente, mi-cuenta).
-- Sin ellas, Postgres responde "column does not exist" y la administración no
-- carga. También antes de abrir la vista previa de Vercel, si esa preview
-- apunta a la misma base.
--
-- Lo de "si falla se pierde solo la marca" vale únicamente para la fila de
-- atribucion_campana.ctwa_clid y para el evento que se le manda a Meta: eso sí
-- va envuelto en try/catch y no frena ninguna venta.
--
-- Seguro para el código que ya está en producción: es puramente aditivo (add
-- column nullable + índices parciales + comentarios), no toca ninguna fila ni
-- ningún constraint, y el código actual no lee estas columnas. Idempotente: se
-- puede volver a correr sin efecto.

alter table clientes add column if not exists meta_source_id text;
alter table clientes add column if not exists meta_ctwa_clid text;
alter table clientes add column if not exists meta_atribuido_en timestamptz;

comment on column clientes.meta_source_id is
  'Id del anuncio Click-to-WhatsApp que trajo a este cliente (referral.source_id). Se copia una sola vez: el primer toque gana.';
comment on column clientes.meta_ctwa_clid is
  'Id del clic en ese anuncio (referral.ctwa_clid). Es lo que Meta pide para atribuirle la compra al anuncio.';
comment on column clientes.meta_atribuido_en is
  'Cuándo se le copió la atribución del anuncio. NULL = sin atribución; mientras sea NULL se puede escribir, después no se pisa.';
comment on column clientes.origen is
  'Por dónde entró: LOCAL (mesón), WEB o META_WHATSAPP (anuncio Click-to-WhatsApp). Sin check a propósito: el enum vive en TypeScript. META_WHATSAPP se trata como LOCAL en todo lo operativo.';

alter table ventas add column if not exists meta_source_id text;
alter table ventas add column if not exists meta_ctwa_clid text;

comment on column ventas.meta_source_id is
  'Anuncio Click-to-WhatsApp al que se le cuenta esta venta. Solo se llena en la primera venta del cliente posterior a clientes.meta_atribuido_en.';
comment on column ventas.meta_ctwa_clid is
  'Clic del anuncio con el que se mandó el Purchase a la Conversions API de Meta (event_id = ventas.id).';

-- La tabla la crea supabase/atribucion-campana-2026-11-30.sql. Si todavía no
-- se aplicó ese script, este alter falla y hay que correr ese primero.
alter table atribucion_campana add column if not exists ctwa_clid text;

comment on column atribucion_campana.ctwa_clid is
  'Click-to-WhatsApp: id del clic del anuncio. Llega por el referral del webhook de WhatsApp o por ?ctwa_clid= en la web.';

-- Parciales: la enorme mayoría de las filas no tiene anuncio, así que el
-- índice solo guarda las que sí.
create index if not exists clientes_meta_source_id_idx on clientes (meta_source_id) where meta_source_id is not null;
create index if not exists ventas_meta_source_id_idx on ventas (meta_source_id) where meta_source_id is not null;
create index if not exists atribucion_campana_ctwa_clid_idx on atribucion_campana (ctwa_clid) where ctwa_clid is not null;

-- Verificación: debe devolver 6 filas (las 3 de clientes, las 2 de ventas y
-- la de atribucion_campana), todas con tipo text o timestamptz.
select c.relname as tabla, a.attname as columna, format_type(a.atttypid, a.atttypmod) as tipo
from pg_attribute a
join pg_class c on c.oid = a.attrelid
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('clientes', 'ventas', 'atribucion_campana')
  and a.attname in ('meta_source_id', 'meta_ctwa_clid', 'meta_atribuido_en', 'ctwa_clid')
  and not a.attisdropped
order by c.relname, a.attname;
