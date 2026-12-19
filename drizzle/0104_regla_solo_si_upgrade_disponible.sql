-- Filtro de exclusión automática de las reglas con espera: al llegar la hora,
-- el mensaje no sale si la venta que lo originó ya no da derecho al upgrade del
-- lavado único (plan contratado, ventana cerrada, upgrade ya comprado o lavado
-- más nuevo). Ver condicionSoloSiUpgradeDisponible en src/db/schema/whatsapp.ts
-- y procesarDisparosProgramados en src/lib/whatsapp/reglas/cron.ts.
-- Las reglas existentes quedan en false: no les cambia nada.
ALTER TABLE "reglas_whatsapp" ADD COLUMN IF NOT EXISTS "condicion_solo_si_upgrade_disponible" boolean DEFAULT false NOT NULL;
