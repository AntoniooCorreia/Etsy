-- Sala Usage do Office: registos manuais do uso das subscrições (Muse, Claude, Gemini/Antigravity).
-- Só acrescenta: tabela e vista novas, nada do que existe muda. Aplica-se ANTES do deploy do código.
-- Os contadores automáticos (chamadas da app à API do Gemini) não vivem aqui: continuam em shop.gemini_calls.
--
-- Um registo nunca se altera nem se apaga: corrigir é acrescentar outro, e o último acrescentado vale.
-- "anulado" (sem número) volta a deixar o período sem registo.
--
-- Desfazer (depois de reverter o código): drop view shop.usage_current; drop table shop.usage_records;

create table if not exists shop.usage_records (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('muse', 'claude', 'antigravity_gemini', 'antigravity_outros')),
  period text not null check (period in ('semanal', 'diario', '5h', 'sem_periodo')),   -- sem_periodo = quem deu o número não disse o período
  measure text not null check (measure in ('usado', 'restante', 'indefinido', 'anulado')),
  pct numeric(5, 2) check (pct between 0 and 100),
  resets_at timestamptz,
  observed_at timestamptz not null,                                   -- quando o número foi visto
  source text not null check (char_length(btrim(source)) between 2 and 200),
  note text check (note is null or char_length(note) <= 300),
  recorded_by text not null check (recorded_by in ('muse', 'antonio')),
  created_at timestamptz not null default now(),
  constraint usage_pct_shape check ((measure = 'anulado') = (pct is null)),
  constraint usage_reset_after check (resets_at is null or (pct is not null and resets_at > observed_at))
);
create index if not exists usage_records_latest on shop.usage_records (provider, period, id desc);

create or replace view shop.usage_current with (security_invoker = true) as
  select distinct on (provider, period) * from shop.usage_records order by provider, period, id desc;

-- só o servidor lê e acrescenta; ninguém altera nem apaga
alter table shop.usage_records enable row level security;
revoke all on shop.usage_records, shop.usage_current from public, anon, authenticated, service_role;
grant select, insert on shop.usage_records to service_role;
grant select on shop.usage_current to service_role;

-- Registos dados pelo Muse na ordem de 22/12 (só entram com a tabela vazia, para a migração se poder repetir).
-- Em dezembro a hora de Lisboa (WET) é igual a UTC.
insert into shop.usage_records (provider, period, measure, pct, resets_at, observed_at, source, note, recorded_by)
select v.provider, v.period, v.measure, v.pct, v.resets_at::timestamptz, v.observed_at::timestamptz, v.source, v.note, 'muse'
from (values
  ('antigravity_gemini', 'semanal', 'restante', 78, '2026-12-25 12:26+00', '2026-12-22 00:10+00', 'agy usage', null),
  ('antigravity_gemini', '5h', 'restante', 100, '2026-12-22 05:10+00', '2026-12-22 00:10+00', 'agy usage', null),
  ('antigravity_outros', 'sem_periodo', 'indefinido', 100, null, '2026-12-22 00:10+00', 'agy usage', 'Registado como foi dado: «Claude/GPT no Antigravity 100%», sem dizer o período nem se é usado ou restante.'),
  ('claude', '5h', 'usado', 98, '2026-12-22 03:50+00', '2026-12-22 00:52+00', 'Painel de uso do Claude.ai', null),
  ('claude', 'semanal', 'usado', 71, '2026-12-26 06:00+00', '2026-12-22 00:52+00', 'Painel de uso do Claude.ai', 'O painel dizia «sábado 06:00».')
) as v (provider, period, measure, pct, resets_at, observed_at, source, note)
where not exists (select 1 from shop.usage_records);
