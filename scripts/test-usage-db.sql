-- Testes da migração 20261227 num Postgres LOCAL (nunca em produção).
-- Uso: createdb usagetest && psql -v ON_ERROR_STOP=1 -d usagetest -f scripts/test-usage-db.sql
\ir shop-stub.sql
\ir ../supabase/migrations/20261227_usage_records.sql
\ir ../supabase/migrations/20261227_usage_records.sql

create or replace function pg_temp.ok(label text, passed boolean) returns void language plpgsql as $$
begin
  if passed is not true then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok: %', label;
end $$;
create or replace function pg_temp.refused(label text, p_role text, q text) returns void language plpgsql as $$
begin
  begin
    execute format('set local role %I', p_role);
    execute q;
  exception when insufficient_privilege or check_violation or not_null_violation then
    raise notice 'ok (recusado): %', label;
    return;
  end;
  raise exception 'DEVIA FALHAR: %', label;
end $$;

select pg_temp.ok('repetir a migração não duplica os 5 registos do Muse', (select count(*) = 5 from shop.usage_records));
select pg_temp.ok('Claude 5 h como foi dado', (select (measure, pct, resets_at) = ('usado'::text, 98::numeric, '2026-12-22 03:50+00'::timestamptz) from shop.usage_current where provider = 'claude' and period = '5h'));
select pg_temp.ok('Claude/GPT no Antigravity sem período inventado', (select period = 'sem_periodo' and measure = 'indefinido' and resets_at is null from shop.usage_current where provider = 'antigravity_outros'));
select pg_temp.ok('Muse e diários sem registo', not exists (select 1 from shop.usage_current where provider = 'muse' or period = 'diario'));

set role service_role;
insert into shop.usage_records (provider, period, measure, pct, observed_at, source, recorded_by) values ('claude', '5h', 'usado', 10, now(), 'teste', 'antonio');
select pg_temp.ok('o último acrescentado vale', (select pct = 10 from shop.usage_current where provider = 'claude' and period = '5h'));
reset role;

select pg_temp.refused('alterar', 'service_role', 'update shop.usage_records set pct = 1');
select pg_temp.refused('apagar', 'service_role', 'delete from shop.usage_records');
select pg_temp.refused('esvaziar', 'service_role', 'truncate shop.usage_records');
select pg_temp.refused('anon lê', 'anon', 'select * from shop.usage_records');
select pg_temp.refused('anon lê a vista', 'anon', 'select * from shop.usage_current');
select pg_temp.refused('anon escreve', 'anon', $q$insert into shop.usage_records (provider, period, measure, pct, observed_at, source, recorded_by) values ('muse','5h','usado',1,now(),'xx','antonio')$q$);
create or replace function pg_temp.ins(vals text) returns text language sql as $$
  select 'insert into shop.usage_records (provider, period, measure, pct, resets_at, observed_at, source, recorded_by) values (' || vals || ')' $$;
select pg_temp.refused('mais de 100', 'service_role', pg_temp.ins($q$'muse','5h','usado',101,null,now(),'xx','antonio'$q$));
select pg_temp.refused('sem número e sem anular', 'service_role', pg_temp.ins($q$'muse','5h','usado',null,null,now(),'xx','antonio'$q$));
select pg_temp.refused('anulado com número', 'service_role', pg_temp.ins($q$'muse','5h','anulado',3,null,now(),'xx','antonio'$q$));
select pg_temp.refused('sem fonte', 'service_role', pg_temp.ins($q$'muse','5h','usado',3,null,now(),'  ','antonio'$q$));
select pg_temp.refused('sem hora', 'service_role', pg_temp.ins($q$'muse','5h','usado',3,null,null,'xx','antonio'$q$));
select pg_temp.refused('renova antes de ser visto', 'service_role', pg_temp.ins($q$'muse','5h','usado',3,now() - interval '1 hour',now(),'xx','antonio'$q$));
select pg_temp.refused('outro autor', 'service_role', pg_temp.ins($q$'muse','5h','usado',3,null,now(),'xx','claude'$q$));
