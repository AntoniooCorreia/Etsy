-- Usage do Alura na sala Usage do Office: plano, créditos, workspace e renovação, sempre com hora e fonte.
-- Só acrescenta: tabela nova, nada do que existe muda. Aplica-se ANTES do deploy do código.
-- Um registo nunca se altera nem se apaga: corrigir é acrescentar outro, e o último acrescentado vale.
-- Não gasta créditos: são leituras feitas no site ou pela consulta de uso do Alura, que é grátis.
--
-- Desfazer (depois de reverter o código): drop table shop.alura_usage;

create table if not exists shop.alura_usage (
  id bigint generated always as identity primary key,
  plan text not null check (plan in ('free', 'basic', 'growth', 'professional')),
  allowance integer not null check (allowance > 0),
  used integer not null check (used >= 0),
  workspace text check (workspace is null or char_length(btrim(workspace)) between 1 and 120),  -- null = esta leitura não dizia o workspace
  renews_on date,                                                                               -- renovação da subscrição; null = não dizia
  method text not null check (method in ('verificado', 'conector')),                            -- visto no site / lido pelo conector
  observed_at timestamptz not null,
  source text not null check (char_length(btrim(source)) between 2 and 200),
  recorded_by text not null check (recorded_by in ('muse', 'antonio', 'claude')),
  created_at timestamptz not null default now()
);

-- só o servidor lê e acrescenta; ninguém altera nem apaga
alter table shop.alura_usage enable row level security;
revoke all on shop.alura_usage from public, anon, authenticated, service_role;
grant select, insert on shop.alura_usage to service_role;

-- Valor verificado pelo António (só entra com a tabela vazia). Em dezembro a hora de Lisboa é igual a UTC.
insert into shop.alura_usage (plan, allowance, used, workspace, renews_on, method, observed_at, source, recorded_by)
select 'basic', 2000, 0, 'Antonio Correia Workspace', '2027-01-24', 'verificado', '2026-12-24 16:52+00', 'platform.alura.io', 'antonio'
where not exists (select 1 from shop.alura_usage);
