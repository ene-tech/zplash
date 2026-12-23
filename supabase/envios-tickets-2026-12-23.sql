-- Regalar / asignar tickets a un tercero desde Mis tickets (dic-2026).
-- Ver src/db/schema/enviosTickets.ts. Seguro de volver a pegar.
create table if not exists envios_tickets (
  id text primary key,
  token text not null unique,
  comprador_email text not null,
  comprador_nombre text,
  destinatario_nombre text not null,
  destinatario_email text not null,
  destinatario_telefono text not null,
  regalo boolean not null default false,
  cantidad integer not null,
  codigos jsonb not null,
  patente text,
  registrado_en timestamptz,
  anulado_en timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists envios_tickets_comprador_idx on envios_tickets (comprador_email);

-- Igual que el resto de las tablas de clientes: solo el servidor la lee.
alter table envios_tickets enable row level security;
