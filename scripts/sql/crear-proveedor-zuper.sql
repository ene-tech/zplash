-- Proveedor ZUPER: nosotros mismos (marca propia).
--
-- Dónde: SQL Editor de Supabase, pegar completo y Run una vez.
-- Qué hace: crea el proveedor con id fijo 'prov-zuper' (el código lo busca
--   por ese id). Se puede correr dos veces sin duplicar.
-- Para qué: en Fabricación → Presentación, "Suma stock a" solo ofrece
--   productos/insumos cuyo proveedor sea ZUPER. Después de correrlo, asignar
--   ZUPER en la ficha de cada producto/insumo que fabricamos.
-- Qué responde: "Success. No rows returned".
-- Qué no toca: otros proveedores ni productos.

insert into proveedores (id, nombre, creado_por)
values ('prov-zuper', 'ZUPER', 'Marca propia (fabricación)')
on conflict (id) do nothing;

-- Opcional: ver qué presentaciones ya existentes apuntan a algo que no es ZUPER
-- (habrá que asignarles el proveedor en su ficha para poder editarlas):
-- select pr.id, coalesce(p.detalle, i.nombre) as destino, coalesce(p.proveedor_id, i.proveedor_id) as proveedor
-- from presentaciones pr
-- left join productos p on p.id = pr.producto_id
-- left join insumos i on i.id = pr.insumo_id
-- where coalesce(p.proveedor_id, i.proveedor_id) is distinct from 'prov-zuper';
