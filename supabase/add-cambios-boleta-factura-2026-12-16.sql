-- Cambio de boleta a factura (Contabilidad → Notas de crédito).
-- Ver src/db/schema/notasCredito.ts (cambiosBoletaFactura).
--
-- Qué hace: crea `cambios_boleta_factura`, una fila por boleta que se cambió
-- por factura: folio, fecha y monto de la boleta (escritos a mano, la boleta
-- sale del POS), datos de la empresa, y los folios de la nota de crédito que
-- la anula y de la factura que la reemplaza (null = no emitido, 0 = sin
-- confirmar). El índice único en boleta_folio impide cambiar dos veces la misma boleta.
-- Qué NO toca: ningún dato existente.
-- Idempotente. Va ANTES del deploy (la pestaña lee la tabla).

create table if not exists cambios_boleta_factura (
  id text primary key,
  boleta_folio integer not null,
  boleta_fecha text not null,
  monto integer not null check (monto > 0),
  rut text not null,
  razon_social text not null,
  giro text not null,
  direccion text not null,
  comuna text,
  ciudad text,
  email text,
  nota_credito_folio integer,
  factura_folio integer,
  creado_en timestamptz not null default now(),
  creado_por text
);
create unique index if not exists cambios_boleta_factura_boleta_idx on cambios_boleta_factura (boleta_folio);

-- La app escribe por Server Actions con DATABASE_URL (se salta RLS); sin
-- policies = denegado desde el cliente.
alter table cambios_boleta_factura enable row level security;
