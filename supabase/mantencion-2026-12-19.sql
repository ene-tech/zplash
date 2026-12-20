alter table if exists public.politicas_aceptadas enable row level security;
alter table if exists public.cierres_caja enable row level security;
alter table if exists public._backup_reinscripciones_sept2026 enable row level security;

update public.suscripciones_oneclick s
set patente = v.nueva, actualizado_en = now()
from (values ('SGGB74', 'SYRL19'), ('JSPW31', 'JTLJ37')) as v(vieja, nueva)
where s.patente = v.vieja
  and exists (select 1 from public.clientes c where c.patente = v.nueva)
  and not exists (select 1 from public.clientes c where c.patente = v.vieja)
  and not exists (select 1 from public.suscripciones_oneclick o where o.patente = v.nueva)
returning s.patente as patente_nueva, s.estado, s.proximo_cobro;