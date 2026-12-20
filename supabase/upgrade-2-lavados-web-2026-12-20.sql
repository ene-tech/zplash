-- Va ANTES del deploy de la rama feat/upgrade-vip-10-dias. Se puede pegar más
-- de una vez sin problema.

-- 1) Interruptor "Enviar solo si el upgrade sigue disponible" de las reglas de
--    mensajes (es drizzle/0104_regla_solo_si_upgrade_disponible.sql). Parte
--    apagado en todas.
alter table reglas_whatsapp
  add column if not exists condicion_solo_si_upgrade_disponible boolean not null default false;

-- 2) La confirmación de pack (SMS y correo) también le llega al que compra en
--    la web los 2 lavados más del lavado con descuento.
update reglas_whatsapp
set condicion_tipo_venta = condicion_tipo_venta || '|Upgrade a Promo 2 Lavados (Descuento) (Web)'
where id in ('sms-pack-confirmacion', 'correo-pack-confirmacion')
  and not ('Upgrade a Promo 2 Lavados (Descuento) (Web)' = any (string_to_array(condicion_tipo_venta, '|')));

-- 3) Comprobación: 2 filas, las dos con "lista" en true y "interruptor" en false.
select nombre,
       'Upgrade a Promo 2 Lavados (Descuento) (Web)' = any (string_to_array(condicion_tipo_venta, '|')) as lista,
       condicion_solo_si_upgrade_disponible as interruptor
from reglas_whatsapp
where id in ('sms-pack-confirmacion', 'correo-pack-confirmacion');
