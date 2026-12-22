-- Testes de shop.gemini_calls num Postgres LOCAL (nunca em produção).
-- Uso: createdb geminitest && psql -v ON_ERROR_STOP=1 -d geminitest -f scripts/test-gemini-db.sql
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
drop schema if exists shop cascade;
create schema shop;
grant usage on schema shop to service_role, anon;
-- como no Supabase: por omissão a service role recebe tudo nas tabelas novas
alter default privileges in schema shop grant all on tables to service_role;
\ir ../supabase/migrations/20261223_gemini_calls.sql
\ir ../supabase/migrations/20261224_gemini_presence.sql

create or replace function pg_temp.check_that(label text, ok boolean) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok: %', label;
end $$;
create or replace function pg_temp.denied(label text, p_role text, q text) returns void language plpgsql as $$
begin
  begin
    execute format('set local role %I', p_role);
    execute q;
  exception when insufficient_privilege then
    raise notice 'ok (recusado): %', label;
    return;
  end;
  raise exception 'DEVIA FALHAR: %', label;
end $$;

select (now() at time zone 'Europe/Lisbon')::date::text as d \gset

set role service_role;
select shop.gemini_reserve(:'d' || ' 06:30') as r \gset
reset role;
select pg_temp.check_that('1.ª reserva aceite (service_role)', (:'r'::jsonb ->> 'ok')::boolean);
select pg_temp.check_that('a mesma reunião é duplicada', shop.gemini_reserve(:'d' || ' 06:30') ->> 'motivo' = 'duplicada');
select shop.gemini_finish((:'r'::jsonb ->> 'id')::uuid, 'timeout');
select pg_temp.check_that('falha fica registada', (select status = 'erro' and error_code = 'timeout' and finished_at is not null from shop.gemini_calls));
select pg_temp.check_that('uma falha não liberta a reunião', shop.gemini_reserve(:'d' || ' 06:30') ->> 'motivo' = 'duplicada');
select shop.gemini_finish((:'r'::jsonb ->> 'id')::uuid, null);
select pg_temp.check_that('uma reserva fechada não reabre', (select status = 'erro' from shop.gemini_calls));
select pg_temp.check_that('reunião de outro dia recusada', shop.gemini_reserve('2020-01-01 06:30') ->> 'motivo' = 'outro_dia');
select pg_temp.check_that('reunião nula recusada', shop.gemini_reserve(null) ->> 'motivo' = 'outro_dia');

select pg_temp.check_that('chamada de presença aceite', (shop.gemini_reserve(:'d' || ' chamada 6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10') ->> 'ok')::boolean);
select pg_temp.check_that('a mesma chamada não gasta duas', shop.gemini_reserve(:'d' || ' chamada 6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10') ->> 'motivo' = 'duplicada');
do $$ begin
  begin
    perform shop.gemini_reserve((now() at time zone 'Europe/Lisbon')::date::text || ' outra coisa');
  exception when check_violation then raise notice 'ok (recusado): chave livre'; return;
  end;
  raise exception 'DEVIA FALHAR: chave livre';
end $$;

-- mais 2 no mesmo dia (outras reuniões, só para encher o dia) = 4, e a 20:30 e outra presença já não entram
insert into shop.gemini_calls (day, meeting, status, error_code) values
  (:'d', '2020-01-01 06:30', 'erro', 'rede'), (:'d', '2020-01-02 06:30', 'publicada', null);
select pg_temp.check_that('teto de 4 por dia, com falhadas', shop.gemini_reserve(:'d' || ' 20:30') ->> 'motivo' = 'teto');
select pg_temp.check_that('teto também para a presença', shop.gemini_reserve(:'d' || ' chamada 6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b11') ->> 'motivo' = 'teto');
select pg_temp.check_that('continuam 4 linhas', (select count(*) = 4 from shop.gemini_calls));

select pg_temp.denied('service_role insere diretamente', 'service_role', $q$insert into shop.gemini_calls (day, meeting) values ('2020-01-01', '2020-01-03 06:30')$q$);
select pg_temp.denied('service_role apaga', 'service_role', $q$delete from shop.gemini_calls$q$);
select pg_temp.denied('service_role altera', 'service_role', $q$update shop.gemini_calls set day = '2020-01-01'$q$);
select pg_temp.denied('anon lê', 'anon', $q$select * from shop.gemini_calls$q$);
select pg_temp.denied('anon reserva', 'anon', $q$select shop.gemini_reserve('2020-01-01 06:30')$q$);
select pg_temp.denied('anon fecha', 'anon', $q$select shop.gemini_finish(gen_random_uuid(), null)$q$);
\echo TODOS OS TESTES DA BASE DE DADOS PASSARAM
