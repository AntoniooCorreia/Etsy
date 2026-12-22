-- Testes de "Gemini assume produção" num Postgres LOCAL (nunca em produção).
-- Uso: createdb gemprod && psql -v ON_ERROR_STOP=1 -d gemprod -f scripts/test-gemini-producao-db.sql
\ir shop-stub.sql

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
  exception when insufficient_privilege or check_violation or raise_exception or unique_violation or not_null_violation then
    raise notice 'ok (recusado): %', label;
    return;
  end;
  raise exception 'DEVIA FALHAR: %', label;
end $$;
create or replace function pg_temp.task(k text, tipo text default 'texto', slug text default null) returns jsonb language sql as $$
  select jsonb_build_object('key', k, 'type', tipo, 'title', 'Tarefa ' || k, 'approval_ref', 'diário 22 Dez 09:00', 'context', '[]'::jsonb,
    'brief', jsonb_build_object('objetivo', k),
    'product', case when tipo = 'produto' then jsonb_build_object('formato', 'pdf', 'slug', slug, 'preco_eur', 4.99, 'categoria_id', 12476, 'nicho', 'teste') end)
$$;
create or replace function pg_temp.state(k text) returns text language sql as $$ select state from shop.gemini_tasks where key = k $$;
-- lê depois da função que está na mesma linha (uma subconsulta normal veria os dados de antes dela)
create or replace function pg_temp.sees(q text) returns boolean language plpgsql as $$ declare r boolean; begin execute 'select ' || q into r; return r; end $$;
create or replace function pg_temp.finish(c jsonb, st text, err text default null, outp jsonb default null) returns boolean language sql as $$
  select shop.gemini_task_finish((c ->> 'call_id')::uuid, st, err, case when st in ('failed', 'blocked') then 'motivo' end, outp, case when outp is null then 'texto' end, '[]',
    '{"model":"m","latency_ms":1200,"input_tokens":10,"output_tokens":20,"thought_tokens":3}')
$$;
select (now() at time zone 'Europe/Lisbon')::date::text as d \gset

-- modo
select pg_temp.ok('nasce desligado', (select count(*) = 0 from shop.gemini_mode) and shop.gemini_task_claim() ->> 'motivo' = 'desligado');
select pg_temp.refused('o Gemini não liga o modo', 'service_role', $q$select shop.gemini_mode_set('gemini', true)$q$);
select pg_temp.refused('o Claude não liga o modo', 'service_role', $q$select shop.gemini_mode_set('claude', true)$q$);
select pg_temp.refused('teto acima de 50', 'service_role', $q$select shop.gemini_mode_set('muse', null, 51)$q$);
select pg_temp.refused('teto de tarefas acima do teto do dia', 'service_role', $q$select shop.gemini_mode_set('muse', null, 4, 5)$q$);

-- tarefas
select shop.gemini_task_add(pg_temp.task('t-um'), 'muse') as a \gset
select pg_temp.ok('tarefa entra na fila com o modo desligado', (:'a'::jsonb ->> 'state') = 'queued' and shop.gemini_task_claim() ->> 'motivo' = 'desligado');
select pg_temp.ok('a mesma tarefa não entra duas vezes', (shop.gemini_task_add(pg_temp.task('t-um'), 'muse') ->> 'repetida')::boolean and pg_temp.sees('count(*) = 1 from shop.gemini_tasks'));
select pg_temp.ok('o mesmo conteúdo com outro id também não', shop.gemini_task_add(pg_temp.task('t-um') || '{"key":"t-outro"}', 'muse') ->> 'id' = :'a'::jsonb ->> 'id');
select pg_temp.ok('o mesmo id com outro conteúdo é recusado', shop.gemini_task_add(pg_temp.task('t-xx') || '{"key":"t-um"}', 'muse') ->> 'motivo' = 'id_usado');
select pg_temp.refused('sem registo do Muse não entra', 'service_role', $q$select shop.gemini_task_add('{"key":"t-sem","type":"texto","title":"Sem ok","brief":{},"context":[]}', 'muse')$q$);
select pg_temp.refused('o Gemini não mete tarefas', 'service_role', $q$select shop.gemini_task_add('{"key":"t-gem","type":"texto","title":"Do Gemini","brief":{},"context":[],"approval_ref":"inventado"}', 'gemini')$q$);

-- o Claude mete tarefas, e só isso
begin;
select shop.gemini_task_add(pg_temp.task('t-claude'), 'claude') as cl \gset
select pg_temp.ok('a tarefa do Claude entra na fila em nome dele', :'cl'::jsonb ->> 'state' = 'queued' and (select added_by = 'claude' from shop.gemini_tasks where key = 't-claude'));
select pg_temp.refused('o Claude não muda o teto', 'service_role', $q$select shop.gemini_mode_set('claude', null, 12, 8)$q$);
select pg_temp.refused('o Claude não rejeita a própria tarefa', 'service_role', $q$select shop.gemini_task_review((select id from shop.gemini_tasks where key = 't-claude'), 'rejeitar', 'claude')$q$);
select shop.gemini_mode_set('muse', true);
update shop.gemini_tasks set queued_at = now() - interval '1 day' where key = 't-claude';
select shop.gemini_task_claim() as cc \gset
select pg_temp.finish(:'cc'::jsonb, 'needs_review', null, '{"texto":"x"}');
select pg_temp.ok('o resultado da tarefa do Claude espera pelo Muse', pg_temp.state('t-claude') = 'needs_review');
select pg_temp.refused('o Claude não aprova o resultado', 'service_role', $q$select shop.gemini_task_review((select id from shop.gemini_tasks where key = 't-claude'), 'aprovar', 'claude', 'registo inventado')$q$);
select pg_temp.refused('o Claude não manda refazer', 'service_role', $q$select shop.gemini_task_review((select id from shop.gemini_tasks where key = 't-claude'), 'refazer', 'claude', null, 'outra vez')$q$);
select pg_temp.ok('o Muse aprova o resultado', shop.gemini_task_review((select id from shop.gemini_tasks where key = 't-claude'), 'aprovar', 'muse', 'diário 22 Dez 10:00') ->> 'state' = 'done');
rollback;

-- reclamar, uma de cada vez
select shop.gemini_mode_set('muse', true);
select pg_temp.ok('defaults: 4 por dia, 2 para tarefas', (select active and daily_cap = 4 and task_cap = 2 and actor = 'muse' from shop.gemini_mode order by id desc limit 1));
select shop.gemini_mode_set('antonio', true);
select pg_temp.ok('repetir não muda quem ligou', (select count(*) = 1 from shop.gemini_mode));
select shop.gemini_task_add(pg_temp.task('t-dois', 'produto', 'slug-dois'), 'antonio');
select pg_temp.ok('slug repetido é recusado', shop.gemini_task_add(pg_temp.task('t-doisb', 'produto', 'slug-dois') || '{"brief":{"objetivo":"z"}}', 'muse') ->> 'motivo' = 'slug_usado');
select shop.gemini_task_claim() as c \gset
select pg_temp.ok('reclama a mais antiga e reserva a chamada', :'c'::jsonb -> 'task' ->> 'key' = 't-um' and (select count(*) = 1 from shop.gemini_calls where task_id is not null and status = 'reservada'));
select pg_temp.ok('com uma a correr não reclama outra', shop.gemini_task_claim() ->> 'motivo' = 'a_correr');
select pg_temp.ok('não se aprova o que está a correr', shop.gemini_task_review((:'a'::jsonb ->> 'id')::uuid, 'aprovar', 'muse', 'diário 10:00') ->> 'motivo' = 'estado');
select pg_temp.ok('fecha com o rascunho', pg_temp.finish(:'c'::jsonb, 'needs_review', null, '{"texto":"x"}'));
select pg_temp.ok('fechar outra vez não faz nada', not pg_temp.finish(:'c'::jsonb, 'failed', 'rede'));
select pg_temp.ok('métricas da chamada guardadas', (select model = 'm' and latency_ms = 1200 and input_tokens = 10 and output_tokens = 20 and thought_tokens = 3 and status = 'publicada' from shop.gemini_calls));

-- decisão
select pg_temp.refused('o Gemini não aprova', 'service_role', format($q$select shop.gemini_task_review('%s', 'aprovar', 'gemini', 'diário 10:00')$q$, :'a'::jsonb ->> 'id'));
select pg_temp.ok('aprovar exige o registo do Muse', shop.gemini_task_review((:'a'::jsonb ->> 'id')::uuid, 'aprovar', 'muse') ->> 'motivo' = 'sem_registo');
select pg_temp.ok('aprovar', shop.gemini_task_review((:'a'::jsonb ->> 'id')::uuid, 'aprovar', 'muse', 'diário 10:00') ->> 'state' = 'done');
select pg_temp.ok('aprovar duas vezes não', shop.gemini_task_review((:'a'::jsonb ->> 'id')::uuid, 'aprovar', 'muse', 'diário 10:00') ->> 'motivo' = 'estado');
select pg_temp.ok('texto aprovado não cria anúncio', (select count(*) = 0 from shop.listings));

-- produto: conteúdo, ficheiros, anúncio só com o ok
select id as p from shop.gemini_tasks where key = 't-dois' \gset
select shop.gemini_task_claim() as c \gset
select pg_temp.finish(:'c'::jsonb, 'running', null, '{"anuncio":{}}');
select pg_temp.ok('produto espera pelos ficheiros', pg_temp.state('t-dois') = 'running');
select pg_temp.ok('ficheiros falhados ficam explicados', shop.gemini_task_files(:'p', 1, null, 'sem storage') and pg_temp.state('t-dois') = 'failed');
select pg_temp.ok('sem ficheiros não se aprova', shop.gemini_task_review(:'p', 'aprovar', 'muse', 'diário 10:00') ->> 'motivo' = 'estado');
select pg_temp.ok('voltar a gerar os ficheiros não gasta chamadas', shop.gemini_task_review(:'p', 'ficheiros', 'antonio') ->> 'state' = 'running' and pg_temp.sees('count(*) = 2 from shop.gemini_calls'));
select pg_temp.ok('ficheiros guardados', shop.gemini_task_files(:'p', 1, '[{"nome":"a.pdf"}]', null) and pg_temp.state('t-dois') = 'needs_review');
select pg_temp.ok('antes do ok não há anúncio', (select count(*) = 0 from shop.listings));
insert into shop.plan_items (id, week_start, day, position, name) values ('11111111-1111-4111-8111-111111111111', :'d', :'d', 1, 'x');
update shop.gemini_tasks set product = product || '{"plano_id":"11111111-1111-4111-8111-111111111111"}' where id = :'p';
select shop.gemini_task_review(:'p', 'aprovar', 'muse', 'diário 11:00', null,
  '{"short_name":"s","title":"T","description":"D","tags":["a","b"],"format":"PDF","images":["storage:gemini/i.png"],"deliverables":[{"label":"a.pdf"}],"price":1,"slug":"do-gemini","status":"publish"}') as r \gset
select pg_temp.ok('aprovar cria o anúncio "ready" com preço, slug e categoria do Muse',
  (select status = 'ready' and price = 4.99 and slug = 'slug-dois' and taxonomy_id = 12476 and etsy_listing_id is null and tags = '{a,b}' and rationale like '%diário 11:00%' from shop.listings where id = (:'r'::jsonb ->> 'listing_id')::uuid));
select pg_temp.ok('e marca a linha da Programação', (select status = 'made' and listing_id is not null from shop.plan_items));

-- teto
select shop.gemini_task_add(pg_temp.task('t-tres'), 'muse');
select pg_temp.ok('teto de tarefas: a 3.ª espera na fila', shop.gemini_task_claim() ->> 'motivo' = 'teto' and pg_temp.state('t-tres') = 'queued' and pg_temp.sees('count(*) = 2 from shop.gemini_calls'));
select pg_temp.ok('as reuniões ainda têm lugar', (shop.gemini_reserve(:'d' || ' 06:30') ->> 'ok')::boolean and (shop.gemini_reserve(:'d' || ' 20:30') ->> 'ok')::boolean);
select shop.gemini_mode_set('muse', null, 4, 4);
select pg_temp.ok('teto do dia conta tudo', shop.gemini_task_claim() ->> 'motivo' = 'teto' and shop.gemini_reserve(:'d' || ' chamada 6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10') ->> 'motivo' = 'teto');
select shop.gemini_mode_set('muse', null, 8, 6);
select shop.gemini_task_claim() as c \gset
select pg_temp.ok('subir o teto liberta a fila', (:'c'::jsonb ->> 'ok')::boolean);

-- falha, refazer e tentativas limitadas
select id as t from shop.gemini_tasks where key = 't-tres' \gset
select pg_temp.finish(:'c'::jsonb, 'failed', 'http_503');
select pg_temp.ok('uma falha não volta sozinha à fila', pg_temp.state('t-tres') = 'failed' and shop.gemini_task_claim() ->> 'motivo' = 'vazia');
select shop.gemini_task_review(:'t', 'refazer', 'muse', null, 'outra vez');
select shop.gemini_task_claim() as c \gset
select pg_temp.ok('refazer gasta outra chamada e leva a resposta anterior', (:'c'::jsonb -> 'task' ->> 'attempts')::int = 2 and :'c'::jsonb ->> 'previous' = 'texto' and (select count(*) = 2 from shop.gemini_calls where task_id = :'t'));
-- servidor morto a meio
update shop.gemini_tasks set claimed_at = now() - interval '11 minutes' where id = :'t';
select pg_temp.ok('tarefa abandonada fica falhada e a chamada conta', shop.gemini_task_claim() ->> 'motivo' = 'vazia' and pg_temp.state('t-tres') = 'failed' and pg_temp.sees(format($q$status = 'erro' and error_code = 'interrompida' from shop.gemini_calls where id = '%s'$q$, :'c'::jsonb ->> 'call_id')));
select pg_temp.ok('a resposta atrasada já não entra', not pg_temp.finish(:'c'::jsonb, 'needs_review', null, '{"texto":"tarde"}'));
select shop.gemini_task_review(:'t', 'refazer', 'muse');
select shop.gemini_task_claim() as c \gset
select pg_temp.finish(:'c'::jsonb, 'blocked');
select pg_temp.ok('no máximo 3 tentativas', shop.gemini_task_review(:'t', 'refazer', 'muse', null, 'x') ->> 'motivo' = 'tentativas');
select pg_temp.ok('rejeitar', shop.gemini_task_review(:'t', 'rejeitar', 'antonio', null, 'não serve') ->> 'state' = 'rejected');

-- desligar trava a tarefa seguinte
select shop.gemini_task_add(pg_temp.task('t-quatro'), 'muse');
select shop.gemini_mode_set('antonio', false);
select pg_temp.ok('desligado não corre', shop.gemini_task_claim() ->> 'motivo' = 'desligado' and pg_temp.state('t-quatro') = 'queued');

-- Sala: mensagens automáticas
select $q$insert into shop.team_messages (channel, author, kind, trigger, body, client_id, mentions, reply_to) values$q$ as ins \gset
set role service_role;
:ins ('geral', 'gemini', 'reporte', 'automatico', 'x', 'fila-1', '{}', null);
reset role;
select pg_temp.refused('uma mensagem por transição', 'service_role', :'ins' || $q$('geral', 'gemini', 'reporte', 'automatico', 'x', 'fila-1', '{}', null)$q$);
select pg_temp.refused('automática nunca é aprovação', 'service_role', :'ins' || $q$('geral', 'gemini', 'aprovacao', 'automatico', 'x', 'fila-2', '{}', null)$q$);
select pg_temp.refused('só o Gemini escreve automáticas', 'service_role', :'ins' || $q$('geral', 'claude', 'reporte', 'automatico', 'x', 'fila-3', '{}', null)$q$);
select pg_temp.refused('automática não chama ninguém', 'service_role', :'ins' || $q$('geral', 'gemini', 'reporte', 'automatico', 'x', 'fila-4', '{claude}', null)$q$);

-- permissões
select pg_temp.refused('service_role não escreve no modo', 'service_role', $q$insert into shop.gemini_mode (active, daily_cap, task_cap, actor) values (true, 50, 50, 'muse')$q$);
select pg_temp.refused('service_role não muda tarefas', 'service_role', $q$update shop.gemini_tasks set state = 'done'$q$);
select pg_temp.refused('service_role não apaga rascunhos', 'service_role', $q$delete from shop.gemini_outputs$q$);
select pg_temp.refused('anon não lê tarefas', 'anon', $q$select * from shop.gemini_tasks$q$);
select pg_temp.refused('anon não lê rascunhos', 'anon', $q$select * from shop.gemini_outputs$q$);
select pg_temp.refused('anon não reclama', 'anon', $q$select shop.gemini_task_claim()$q$);
select pg_temp.refused('anon não liga', 'anon', $q$select shop.gemini_mode_set('muse', true)$q$);
select pg_temp.refused('authenticated não decide', 'authenticated', $q$select shop.gemini_task_review(gen_random_uuid(), 'rejeitar', 'muse')$q$);
\echo TODOS OS TESTES DA FILA NA BASE DE DADOS PASSARAM
