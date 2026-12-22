-- Testes da migração da Sala da equipa num Postgres LOCAL (nunca em produção).
-- Uso: createdb salatest && psql -v ON_ERROR_STOP=1 -d salatest -f scripts/test-sala-db.sql
-- Cria os papéis e o schema mínimos do Supabase, aplica a migração e verifica que o permitido passa
-- e o proibido falha. Termina com "TODOS OS TESTES DA BASE DE DADOS PASSARAM".
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
drop schema if exists shop cascade;
create schema shop;
grant usage on schema shop to service_role;
create table shop.settings (key text primary key, value jsonb not null, updated_at timestamptz);
\ir ../supabase/migrations/20261221_team_room.sql
\ir ../supabase/migrations/20261222_team_meetings.sql

-- falha se o SQL passar
create or replace function pg_temp.must_fail(label text, q text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok (recusado): % -> %', label, sqlerrm;
    return;
  end;
  raise exception 'DEVIA FALHAR: %', label;
end $$;

-- permitido
insert into shop.team_messages (id, channel, author, kind, body, mentions, trigger)
  values ('00000000-0000-0000-0000-000000000001', 'geral', 'antonio', 'pergunta', '@claude ponto?', '{claude}', 'humano');
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot)
  values ('geral', 'claude', 'reporte', 'feito', 'sync', '2026-12-21 19:30');
insert into shop.team_messages (id, channel, author, kind, body, mentions, trigger, reply_to, depth)
  values ('00000000-0000-0000-0000-000000000002', 'geral', 'claude', 'reporte', 'resposta @muse', '{muse}', 'chamado', '00000000-0000-0000-0000-000000000001', 1);
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot)
  values ('aprovacoes', 'muse', 'aprovacao', 'aprovado', 'sync', '2026-12-21 19:30');
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, details)
  values ('alteracoes', 'gemini', 'alteracao', 'mudei', 'sync', '2026-12-21 19:30', '{"antes":"a","depois":"b","porque":"c"}');
insert into shop.team_messages (channel, author, kind, body, trigger, details)
  values ('alteracoes', 'antonio', 'alteracao', 'mudei', 'humano', '{"antes":"a","depois":"b","porque":"c"}');
insert into shop.team_presence (agent, state, task) values ('claude', 'a_rever', 'kit');
insert into shop.team_presence_events (agent, state) values ('claude', 'a_rever');

-- proibido
select pg_temp.must_fail('4) segundo relatório do mesmo agente no mesmo sync',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot) values ('alteracoes', 'claude', 'pergunta', 'outra', 'sync', '2026-12-21 19:30')$q$);
select pg_temp.must_fail('segunda resposta à mesma chamada',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, reply_to, depth) values ('geral', 'claude', 'reporte', 'x', 'chamado', '00000000-0000-0000-0000-000000000001', 1)$q$);
select pg_temp.must_fail('agente não chamado responde',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, reply_to, depth) values ('geral', 'gemini', 'reporte', 'x', 'chamado', '00000000-0000-0000-0000-000000000001', 1)$q$);
select pg_temp.must_fail('resposta em cadeia (responder a uma resposta)',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, reply_to, depth) values ('geral', 'muse', 'reporte', 'x', 'chamado', '00000000-0000-0000-0000-000000000002', 1)$q$);
select pg_temp.must_fail('Claude aprova',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot) values ('aprovacoes', 'claude', 'aprovacao', 'ok', 'sync', '2026-12-21 20:30')$q$);
select pg_temp.must_fail('3) António aprova',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger) values ('aprovacoes', 'antonio', 'aprovacao', 'ok', 'humano')$q$);
select pg_temp.must_fail('3) António corta',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger) values ('aprovacoes', 'antonio', 'corte', 'fora', 'humano')$q$);
select pg_temp.must_fail('agente com gatilho humano',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger) values ('geral', 'gemini', 'nota', 'x', 'humano')$q$);
select pg_temp.must_fail('6) alteração sem porquê',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('alteracoes', 'antonio', 'alteracao', 'x', 'humano', '{"antes":"a","depois":"b"}')$q$);
select pg_temp.must_fail('6) alteração com valor vazio',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('alteracoes', 'antonio', 'alteracao', 'x', 'humano', '{"antes":" ","depois":"b","porque":"c"}')$q$);
select pg_temp.must_fail('6) alteração com valor não-texto',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('alteracoes', 'antonio', 'alteracao', 'x', 'humano', '{"antes":1,"depois":"b","porque":"c"}')$q$);
select pg_temp.must_fail('6) alteração com campo a mais',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('alteracoes', 'antonio', 'alteracao', 'x', 'humano', '{"antes":"a","depois":"b","porque":"c","x":"y"}')$q$);
select pg_temp.must_fail('6) alteração com valor > 500',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('alteracoes', 'antonio', 'alteracao', 'x', 'humano', jsonb_build_object('antes', repeat('a', 501), 'depois', 'b', 'porque', 'c'))$q$);
select pg_temp.must_fail('6) detalhes > 2000 caracteres',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('geral', 'antonio', 'nota', 'x', 'humano', jsonb_build_object('a', repeat('a', 2100)))$q$);
select pg_temp.must_fail('6) detalhes que não são objeto',
  $q$insert into shop.team_messages (channel, author, kind, body, trigger, details) values ('geral', 'antonio', 'nota', 'x', 'humano', '[1,2]')$q$);
select pg_temp.must_fail('editar mensagem', $q$update shop.team_messages set body = 'mudei'$q$);
select pg_temp.must_fail('apagar mensagem', $q$delete from shop.team_messages$q$);
select pg_temp.must_fail('truncate', $q$truncate shop.team_messages$q$);
select pg_temp.must_fail('estado inventado', $q$insert into shop.team_presence (agent, state) values ('gemini', 'dormir')$q$);
select pg_temp.must_fail('anon lê mensagens', $q$set local role anon; select count(*) from shop.team_messages$q$);

-- reuniões (06:30 e 20:30)
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','claude','reporte','estado do dia','sync','2026-12-22 06:30','2026-12-22 06:30');
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','gemini','reporte','estado','sync','2026-12-22 06:30','2026-12-22 06:30');
insert into shop.team_messages (channel, author, kind, body, trigger, meeting) values ('reunioes','antonio','nota','eu vejo','humano','2026-12-22 06:30');
insert into shop.team_messages (channel, author, kind, body, trigger, meeting) values ('reunioes','antonio','pergunta','e mais','humano','2026-12-22 06:30');
insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting, details) values ('reunioes','muse','resumo','orientação','sync','2026-12-22 06:30','2026-12-22 06:30','{"decisoes":"1) aprovar X"}');
select pg_temp.must_fail('agente fala 2x na reunião', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','claude','nota','outra','sync','2026-12-22 06:30','2026-12-22 06:30')$q$);
select pg_temp.must_fail('reunião às 07:30', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','claude','nota','x','sync','2026-12-22 07:30','2026-12-22 07:30')$q$);
select pg_temp.must_fail('agente na reunião fora do sync dela', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','gemini','nota','x','sync','2026-12-22 20:30','2026-12-23 06:30')$q$);
select pg_temp.must_fail('reunioes sem reunião', $q$insert into shop.team_messages (channel, author, kind, body, trigger) values ('reunioes','antonio','nota','x','humano')$q$);
select pg_temp.must_fail('geral com reunião', $q$insert into shop.team_messages (channel, author, kind, body, trigger, meeting) values ('geral','antonio','nota','x','humano','2026-12-22 06:30')$q$);
select pg_temp.must_fail('Claude publica resumo', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting, details) values ('reunioes','claude','resumo','x','sync','2026-12-22 20:30','2026-12-22 20:30','{"decisoes":"a"}')$q$);
select pg_temp.must_fail('António publica resumo', $q$insert into shop.team_messages (channel, author, kind, body, trigger, meeting, details) values ('reunioes','antonio','resumo','x','humano','2026-12-22 20:30','{"decisoes":"a"}')$q$);
select pg_temp.must_fail('resumo sem decisões', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, meeting) values ('reunioes','muse','resumo','x','sync','2026-12-22 20:30','2026-12-22 20:30')$q$);
select pg_temp.must_fail('resumo fora das reuniões', $q$insert into shop.team_messages (channel, author, kind, body, trigger, sync_slot, details) values ('geral','muse','resumo','x','sync','2026-12-22 19:30','{"decisoes":"a"}')$q$);
select pg_temp.must_fail('agente responde a chamada na reunião', $q$insert into shop.team_messages (channel, author, kind, body, trigger, reply_to, depth, meeting) select 'reunioes','claude','nota','x','chamado', id, 1, '2026-12-22 06:30' from shop.team_messages where author='antonio' and channel='reunioes' limit 1$q$);
do $$ begin
  if (select messages from shop.team_meetings_v where meeting = '2026-12-22 06:30') <> 5 then raise exception 'vista de reuniões errada'; end if;
  if (select decisions from shop.team_meetings_v where meeting = '2026-12-22 06:30') <> '1) aprovar X' then raise exception 'decisões em falta na vista'; end if;
end $$;

do $$ begin
  if has_table_privilege('service_role', 'shop.team_messages', 'UPDATE') or has_table_privilege('service_role', 'shop.team_messages', 'DELETE')
     or has_table_privilege('service_role', 'shop.team_messages', 'TRUNCATE') or has_table_privilege('service_role', 'shop.team_presence_events', 'DELETE')
  then raise exception 'service_role ainda pode alterar/apagar mensagens'; end if;
  if not has_table_privilege('service_role', 'shop.team_messages', 'INSERT') or not has_table_privilege('service_role', 'shop.team_meetings_v', 'SELECT')
  then raise exception 'service_role perdeu INSERT/SELECT'; end if;
end $$;

do $$ begin
  if (select count(*) from shop.team_messages) <> 11 then raise exception 'esperava 11 mensagens, há %', (select count(*) from shop.team_messages); end if;
  raise notice 'TODOS OS TESTES DA BASE DE DADOS PASSARAM';
end $$;
