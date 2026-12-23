-- De dónde vino cada inscrito del sorteo (23-dic-2026). Ver
-- src/db/schema/sorteo.ts. Solo agrega columnas vacías: no toca las
-- inscripciones que ya existen. Se puede pegar dos veces.
alter table sorteo_participantes add column if not exists utm_source text;
alter table sorteo_participantes add column if not exists utm_medium text;
alter table sorteo_participantes add column if not exists utm_campaign text;
alter table sorteo_participantes add column if not exists utm_content text;
alter table sorteo_participantes add column if not exists fbclid text;
