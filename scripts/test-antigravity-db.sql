-- Testes da migração 20261225 num Postgres LOCAL (nunca em produção).
-- Uso: createdb agtest && psql -v ON_ERROR_STOP=1 -d agtest -f scripts/test-antigravity-db.sql
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
alter role service_role bypassrls; -- como no Supabase
drop schema if exists shop cascade;
create schema shop;
grant usage on schema shop to service_role;
create table shop.settings (key text primary key, value jsonb not null, updated_at timestamptz);
\i supabase/migrations/20261221_team_room.sql
insert into shop.team_presence (agent, state, task) values ('gemini', 'parado', 'Online na Sala');
\i supabase/migrations/20261225_gemini_antigravity.sql
\i supabase/migrations/20261225_gemini_antigravity.sql

create or replace function pg_temp.must_fail(label text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when check_violation then raise notice 'ok (recusado): %', label; return; end;
  raise exception 'DEVIA FALHAR: %', label;
end $$;
set role service_role;
insert into shop.team_presence (agent, state) values ('claude', 'parado'); -- o código anterior continua a gravar
update shop.team_presence set state = 'a_trabalhar', task = 't', origin = 'antigravity', set_by = 'muse', expires_at = now() where agent = 'gemini';
insert into shop.team_presence_events (agent, state, task, origin, set_by) values ('gemini', 'a_trabalhar', 't', 'antigravity', 'antonio');
insert into shop.team_presence_events (agent, state) values ('claude', 'parado');
reset role;
select pg_temp.must_fail('marcar o Claude por esta via', $q$update shop.team_presence set origin = 'antigravity', set_by = 'muse', expires_at = now() where agent = 'claude'$q$);
select pg_temp.must_fail('marcado por outro agente', $q$update shop.team_presence set set_by = 'claude' where agent = 'gemini'$q$);
select pg_temp.must_fail('sem quem marcou', $q$update shop.team_presence set set_by = null where agent = 'gemini'$q$);
select pg_temp.must_fail('sem validade', $q$update shop.team_presence set expires_at = null where agent = 'gemini'$q$);
select pg_temp.must_fail('auditoria sem autor', $q$insert into shop.team_presence_events (agent, state, origin) values ('gemini', 'parado', 'antigravity')$q$);
\echo TODOS OS TESTES DA BASE DE DADOS PASSARAM
