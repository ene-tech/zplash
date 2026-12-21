-- Alias de cada patente, que el cliente escribe en Mi Cuenta ("Camioneta de
-- Pedro") para reconocer los vehículos de una flota. Pedido del dueño,
-- 21-dic-2026. Columna nueva y vacía: no cambia ningún dato existente.
-- Se puede pegar más de una vez sin problema.
--
-- Va ANTES del deploy: el código nuevo lee clientes.alias.
alter table clientes add column if not exists alias text;
