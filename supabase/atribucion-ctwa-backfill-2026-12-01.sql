-- OPCIONAL — NO correr junto con el deploy. Rellena hacia atrás la atribución
-- de los anuncios Click-to-WhatsApp (1-dic-2026).
--
-- Requisito: supabase/atribucion-ctwa-2026-12-01.sql ya aplicado (las columnas
-- tienen que existir).
--
-- Qué hace: toma las conversaciones de WhatsApp que YA están enlazadas a una
-- ficha de cliente y que tienen anuncio_origen (el referral del anuncio), y
--   1. copia el anuncio y el clic a la ficha del cliente, y le pone
--      origen = 'META_WHATSAPP' solo si no era 'WEB' y la ficha se creó en o
--      después del clic;
--   2. copia esos mismos datos a la PRIMERA venta de ese cliente con fecha
--      igual o posterior a anuncio_origen_en.
--
-- Qué NO toca:
--   * Clientes que ya tengan meta_atribuido_en (el primer toque gana).
--   * Clientes con origen 'WEB' (esos los trajo la web, no el anuncio): se les
--     copia el anuncio pero NO se les cambia el origen.
--   * El origen de las fichas que existían ANTES del clic (6 de las 17
--     enlazadas, a nov-2026): a esos no los trajo el anuncio, los reactivó. Se
--     les copia la marca para poder medir la reactivación y nada más.
--   * Ventas anteriores al clic del anuncio, y ventas que ya tengan
--     meta_source_id.
--   * Conversaciones sin cliente_id (73 de las 102 con anuncio, a nov-2026):
--     esas no se pueden atribuir sin saber a qué ficha corresponden. De ahí en
--     adelante las engancha sola la app, por teléfono, cuando el cliente pasa
--     por el mesón.
--
-- Para qué sirve entonces: la app ya se pone al día sola con los que VUELVEN
-- (cualquier ingreso o venta atribuye su conversación, ver
-- vincularConversacionesDeClientes). Esto es para no esperar a que vuelvan y
-- poder medir hoy la campaña de noviembre.
--   * atribucion_campana: no inserta filas, y NO le manda nada a Meta. Los
--     eventos de la Conversions API solo valen 7 días hacia atrás, así que
--     mandar compras viejas no sirve y además ensucia los datos del anuncio.
--
-- Cómo correrlo (SQL Editor de Supabase, proyecto de producción):
--   PASO 1 — pegar solo el SELECT de abajo y mirar el resultado: es la lista
--            exacta de fichas y ventas que se van a tocar, con el anuncio y la
--            fecha del clic. Si algo no cuadra (una venta muy anterior, una
--            ficha que claramente no vino del anuncio), parar acá.
--   PASO 2 — si la lista se ve bien, pegar el bloque BEGIN...COMMIT completo.
--            Responde "UPDATE n" dos veces (fichas y ventas) y después el
--            resumen final.
-- Es idempotente: volver a correrlo no cambia nada más (los guards
-- meta_atribuido_en is null / meta_source_id is null lo impiden).

-- ============================ PASO 1: ver qué toca ============================

select
  cl.id as cliente_id,
  cl.patente,
  cl.origen as origen_actual,
  -- Mismo case que el update del PASO 2: así se ve de antemano a quién le
  -- cambia el origen y a quién no (ficha anterior al clic = reactivación).
  case
    when cl.origen = 'WEB' or cl.creado_en < coalesce(c.anuncio_origen_en, c.creado_en) then cl.origen
    else 'META_WHATSAPP'
  end as origen_nuevo,
  cl.creado_en as ficha_creada_en,
  c.anuncio_origen ->> 'source_id' as anuncio,
  c.anuncio_origen ->> 'ctwa_clid' as clic,
  c.anuncio_origen_en as clic_en,
  (
    select v.id || ' / ' || v.tipo || ' / ' || to_char(v.fecha, 'DD-MM-YYYY')
    from ventas v
    where v.cliente_id = cl.id and v.fecha >= coalesce(c.anuncio_origen_en, c.creado_en)
    order by v.fecha asc, v.id asc
    limit 1
  ) as primera_venta_despues_del_clic
from conversaciones_whatsapp c
join clientes cl on cl.id = c.cliente_id
where c.anuncio_origen is not null
  and cl.meta_atribuido_en is null
  and coalesce(c.anuncio_origen ->> 'source_id', c.anuncio_origen ->> 'ctwa_clid') is not null
order by c.anuncio_origen_en desc;

-- ============================ PASO 2: aplicarlo ==============================

begin;

update clientes cl
set meta_source_id = c.anuncio_origen ->> 'source_id',
    meta_ctwa_clid = c.anuncio_origen ->> 'ctwa_clid',
    meta_atribuido_en = coalesce(c.anuncio_origen_en, c.creado_en),
    -- WEB no se pisa nunca (ese cliente lo trajo la web) ni tampoco una ficha
    -- anterior al clic (al anuncio le toca la reactivación, no el origen).
    origen = case
      when cl.origen = 'WEB' or cl.creado_en < coalesce(c.anuncio_origen_en, c.creado_en) then cl.origen
      else 'META_WHATSAPP'
    end
from conversaciones_whatsapp c
where c.cliente_id = cl.id
  and c.anuncio_origen is not null
  and cl.meta_atribuido_en is null
  and coalesce(c.anuncio_origen ->> 'source_id', c.anuncio_origen ->> 'ctwa_clid') is not null;

with primeras as (
  select distinct on (v.cliente_id)
    v.id,
    cl.meta_source_id,
    cl.meta_ctwa_clid
  from ventas v
  join clientes cl on cl.id = v.cliente_id
  where cl.meta_atribuido_en is not null
    and v.fecha >= cl.meta_atribuido_en
  order by v.cliente_id, v.fecha asc, v.id asc
)
update ventas v
set meta_source_id = p.meta_source_id,
    meta_ctwa_clid = p.meta_ctwa_clid
from primeras p
where p.id = v.id
  and v.meta_source_id is null;

commit;

-- Resumen: cuántas fichas y cuántas ventas quedaron atribuidas, por anuncio.
select
  coalesce(cl.meta_source_id, '(sin anuncio)') as anuncio,
  count(distinct cl.id) as clientes,
  count(distinct v.id) as ventas,
  coalesce(sum(v.precio), 0) as monto
from clientes cl
left join ventas v on v.cliente_id = cl.id and v.meta_source_id is not null
where cl.meta_atribuido_en is not null
group by 1
order by clientes desc;
