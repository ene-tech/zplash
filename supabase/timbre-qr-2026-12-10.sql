-- Timbre por QR: llamados de clientes desde las zonas del local (ver src/db/schema/timbre.ts).
-- Seguro de re-pegar. Sin acceso para anon: solo lo usa el servidor.
create table if not exists llamados_timbre (
  id text primary key,
  zona text not null,
  patente text,
  mensaje text,
  creado_en timestamptz not null default now(),
  atendido_en timestamptz,
  atendido_por text
);
create index if not exists llamados_timbre_pendientes_idx on llamados_timbre (atendido_en, creado_en);
alter table llamados_timbre enable row level security;
