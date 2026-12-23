-- Tarjeta guardada al comprar tickets (29-nov-2026): la casilla "guardar mi
-- tarjeta para próximas compras" de /pagar. solo_compras = esa tarjeta NO es
-- renovación automática (el cron nunca le cobra un plan); compra_pendiente = lo
-- que el retorno de la inscripción cobra apenas Transbank confirma la tarjeta.
-- Seguro de re-pegar. No toca filas existentes (todas quedan solo_compras=false).
alter table suscripciones_oneclick add column if not exists solo_compras boolean not null default false;
alter table suscripciones_oneclick add column if not exists compra_pendiente text;
