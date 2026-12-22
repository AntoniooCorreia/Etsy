-- Testes da migração dos KPIs ao vivo num Postgres LOCAL e vazio (nunca em produção).
-- psql -v ON_ERROR_STOP=1 -f scripts/test-kpis-vivo-db.sql <base de testes>
\set ON_ERROR_STOP 1
\ir shop-stub.sql
create table shop.inventory (listing_id bigint primary key, title text not null, state text not null default 'active', views int, favorers int, sales int, synced_at timestamptz default now());
insert into shop.inventory (listing_id, title) values (1, 'A'), (2, 'B');
\ir ../supabase/migrations/20261230_kpis_ao_vivo.sql
-- repetir a migração não parte nada
\ir ../supabase/migrations/20261230_kpis_ao_vivo.sql
-- segunda migração, também duas vezes
\ir ../supabase/migrations/20261231_kpis_saldo.sql
\ir ../supabase/migrations/20261231_kpis_saldo.sql

set role service_role;
do $$
declare n int;
begin
  if (select count(*) from shop.kpi_cache) <> 6 then raise exception 'faltam linhas'; end if;
  if (select count(*) from shop.inventory where winner_at is not null) <> 0 then raise exception 'ninguém devia estar apontado'; end if;

  -- o lock deixa passar um; o segundo encontra next_at no futuro
  update shop.kpi_cache set tried_at = '2026-12-22T11:00:00.123Z', next_at = now() + interval '90 s' where key = 'lock' and next_at <= now();
  get diagnostics n = row_count; if n <> 1 then raise exception 'o primeiro devia entrar'; end if;
  update shop.kpi_cache set tried_at = now(), next_at = now() + interval '90 s' where key = 'lock' and next_at <= now();
  get diagnostics n = row_count; if n <> 0 then raise exception 'o segundo não devia entrar'; end if;
  -- só o dono liberta
  update shop.kpi_cache set next_at = now() where key = 'lock' and tried_at = '2026-12-22T11:00:00.124Z';
  get diagnostics n = row_count; if n <> 0 then raise exception 'outro libertou o lock'; end if;
  update shop.kpi_cache set next_at = now() where key = 'lock' and tried_at = '2026-12-22T11:00:00.123Z';
  get diagnostics n = row_count; if n <> 1 then raise exception 'o dono não libertou'; end if;

  begin insert into shop.kpi_cache (key) values ('orders'); raise exception 'devia recusar'; exception when insufficient_privilege then null; end;
  begin delete from shop.kpi_cache; raise exception 'devia recusar'; exception when insufficient_privilege then null; end;

  -- vencedor: marca completa ou nada
  update shop.inventory set winner_at = now(), winner_by = 'muse', winner_note = 'x' where listing_id = 1;
  begin update shop.inventory set winner_by = 'claude' where listing_id = 1; raise exception 'devia recusar'; exception when check_violation then null; end;
  begin update shop.inventory set winner_at = now() where listing_id = 2; raise exception 'devia recusar'; exception when check_violation then null; end;
  begin update shop.inventory set winner_note = 'x' where listing_id = 2; raise exception 'devia recusar'; exception when check_violation then null; end;
  -- a leitura diária do Etsy (upsert sem estas colunas) não tira a marca
  insert into shop.inventory (listing_id, title, views) values (1, 'A2', 5) on conflict (listing_id) do update set title = excluded.title, views = excluded.views;
  if (select winner_by from shop.inventory where listing_id = 1) is distinct from 'muse' then raise exception 'a leitura diária apagou a marca'; end if;
  update shop.inventory set winner_at = null, winner_by = null, winner_note = null where listing_id = 1;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from shop.kpi_cache; raise exception 'anon não devia ler'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'kpis ao vivo: base de dados ok' as resultado;
