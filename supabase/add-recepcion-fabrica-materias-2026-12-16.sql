-- Detalle de lo que puso la fábrica (la química) en cada recepción.
-- Ver src/db/schema/inventario/fabricacion.ts (recepcionFabricaMaterias).
--
-- Qué hace: crea `recepcion_fabrica_materias`, una fila por materia prima que
-- la fábrica puso porque no alcanzó lo nuestro: cantidad, precio neto por
-- unidad y monto. Lo usa la pestaña "Cuenta química" de Fabricación.
-- Qué NO toca: ningún dato existente. Las recepciones anteriores siguen con
-- su total en pesos (total_materias_fabrica) pero sin el detalle por materia
-- prima: la pestaña las muestra como "sin detalle".
-- Idempotente. Va ANTES del deploy (la pantalla de Fabricación lee la tabla).

create table if not exists recepcion_fabrica_materias (
  id text primary key,
  recepcion_id text not null references recepciones_fabrica(id) on delete cascade,
  -- set null: la fila se sigue leyendo (nombre y unidad copiados) aunque se borre la materia prima.
  materia_prima_id text references materias_primas(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric not null,
  -- Neto, por unidad, congelado al recibir.
  precio_unitario numeric not null default 0,
  -- Neto: cantidad × precio_unitario, redondeado.
  monto numeric not null default 0
);
create index if not exists recepcion_fabrica_materias_recepcion_idx on recepcion_fabrica_materias (recepcion_id);

-- Misma política que el resto de Fabricación: la app escribe por Server
-- Actions con DATABASE_URL (se salta RLS); sin policies = denegado desde el cliente.
alter table recepcion_fabrica_materias enable row level security;
