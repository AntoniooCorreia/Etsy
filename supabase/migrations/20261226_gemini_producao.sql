-- "Gemini assume produção": quando o Claude fica sem uso, o servidor corre tarefas JÁ APROVADAS pelo Muse
-- com a API grátis do Gemini e deixa o resultado à espera da revisão do Muse.
-- Aplica-se depois de 20261225_gemini_antigravity.sql e ANTES do deploy do código que a usa. O modo nasce DESLIGADO.
--
-- O que a base de dados garante, mesmo que o servidor se engane:
--   * só o Muse (token) ou o António (sessão do painel) ligam o modo, mudam o teto, metem tarefas e decidem;
--   * nenhuma tarefa entra, e nenhum resultado é aprovado, sem a referência ao registo do Muse;
--   * a mesma tarefa (identificador ou conteúdo) entra uma só vez; uma tarefa corre de cada vez;
--   * reclamar a tarefa e reservar a chamada é uma operação só, dentro do teto do dia; sem reserva não há chamada;
--   * cada tentativa é um pedido humano: nada volta sozinho à fila; no máximo max_attempts por tarefa;
--   * aprovar um produto cria o anúncio na fila do painel ("ready"); nada aqui envia ou publica no Etsy.
-- A service role lê estas tabelas mas só escreve através das funções.
--
-- Desfazer: 1) desligar o modo no Office; 2) repor o código anterior (a tabela gemini_calls continua compatível com ele);
--   3) se for mesmo para apagar (perde-se o histórico de tarefas e rascunhos):
--      drop function shop.gemini_task_review(uuid,text,text,text,text,jsonb), shop.gemini_task_files(uuid,int,jsonb,text),
--        shop.gemini_task_finish(uuid,text,text,text,jsonb,text,jsonb,jsonb), shop.gemini_task_claim(), shop.gemini_task_sweep(),
--        shop.gemini_task_add(jsonb,text), shop.gemini_mode_set(text,boolean,int,int,text);
--      alter table shop.gemini_calls drop column task_id; drop table shop.gemini_outputs, shop.gemini_tasks;
--      e correr outra vez as funções gemini_reserve/gemini_finish de 20261223_gemini_calls.sql
--      (antes: drop function shop.gemini_finish(uuid,text,jsonb); depois: drop table shop.gemini_mode).
--   As mensagens "automatico" da Sala ficam: a tabela é só de acréscimo.

/* ---------- modo e teto: cada linha é o estado completo a partir desse momento; a última vale ---------- */
create table if not exists shop.gemini_mode (
  id bigint generated always as identity primary key,
  active boolean not null,
  daily_cap int not null check (daily_cap between 0 and 50),   -- chamadas por dia, TODAS (reuniões, presença e tarefas)
  task_cap int not null check (task_cap between 0 and 50),     -- dessas, quantas podem ser de tarefas
  actor text not null check (actor in ('muse', 'antonio')),
  note text check (note is null or char_length(note) <= 300),
  at timestamptz not null default now(),
  constraint gemini_task_cap_within check (task_cap <= daily_cap)
);

/* ---------- fila ---------- */
create table if not exists shop.gemini_tasks (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9._-]{2,79}$'),        -- identificador dado por quem mete a tarefa
  content_hash text not null unique,                                          -- o mesmo pedido com outro nome também não repete
  type text not null check (type in ('texto', 'codigo', 'produto')),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  brief jsonb not null check (jsonb_typeof(brief) = 'object'),
  context jsonb not null default '[]' check (jsonb_typeof(context) = 'array'),
  product jsonb,                                                              -- decidido pelo Muse: slug, formato, preço, categoria…
  approval_ref text not null check (char_length(btrim(approval_ref)) between 5 and 300),
  added_by text not null check (added_by in ('muse', 'antonio')),
  state text not null default 'queued'
    check (state in ('queued', 'running', 'needs_review', 'done', 'failed', 'blocked', 'rejected')),
  reason text check (reason is null or char_length(reason) <= 1000),
  attempts int not null default 0,
  max_attempts int not null default 3 check (max_attempts between 1 and 5),
  redo_note text check (redo_note is null or char_length(redo_note) <= 2000),
  listing_id uuid references shop.listings (id) on delete set null,
  created_at timestamptz not null default now(),
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  reviewed_at timestamptz,
  constraint gemini_attempts_within check (attempts between 0 and max_attempts),
  constraint gemini_product_shape check ((type = 'produto') = (product is not null))
);
create index if not exists gemini_tasks_queue on shop.gemini_tasks (queued_at) where state = 'queued';
create unique index if not exists gemini_tasks_one_running on shop.gemini_tasks ((true)) where state = 'running';

/* ---------- registo de cada chamada: o mesmo contador de sempre, com mais colunas ---------- */
alter table shop.gemini_calls add column if not exists task_id uuid references shop.gemini_tasks (id);
alter table shop.gemini_calls add column if not exists model text check (model is null or char_length(model) <= 60);
alter table shop.gemini_calls add column if not exists input_tokens int;
alter table shop.gemini_calls add column if not exists output_tokens int;    -- texto da resposta
alter table shop.gemini_calls add column if not exists thought_tokens int;   -- raciocínio do modelo
alter table shop.gemini_calls add column if not exists latency_ms int;

alter table shop.gemini_calls drop constraint if exists gemini_calls_meeting_check;
alter table shop.gemini_calls add constraint gemini_calls_meeting_check check (
  meeting ~ '^\d{4}-\d{2}-\d{2} (06:30|20:30|chamada [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|tarefa [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12} [1-9])$'
);
alter table shop.gemini_calls drop constraint if exists gemini_calls_task_shape;
alter table shop.gemini_calls add constraint gemini_calls_task_shape check ((meeting ~ ' tarefa ') = (task_id is not null));

/* ---------- um rascunho por tentativa, também quando a resposta não serve ---------- */
create table if not exists shop.gemini_outputs (
  task_id uuid not null references shop.gemini_tasks (id),
  attempt int not null,
  call_id uuid not null unique references shop.gemini_calls (id),
  valid boolean not null,
  output jsonb,                                      -- saída estruturada e validada
  raw text check (raw is null or char_length(raw) <= 200000),  -- só quando a saída foi recusada
  warnings jsonb not null default '[]',              -- avisos automáticos para o Muse
  files jsonb,                                       -- [{nome, caminho, tipo, bytes, detalhe}] gerados pelo servidor
  decision text check (decision in ('aprovar', 'rejeitar', 'refazer')),
  decided_by text check (decided_by in ('muse', 'antonio')),
  decided_at timestamptz,
  decision_ref text,
  decision_note text,
  created_at timestamptz not null default now(),
  primary key (task_id, attempt),
  constraint gemini_output_valid check (valid = (output is not null))
);

alter table shop.gemini_mode enable row level security;
alter table shop.gemini_tasks enable row level security;
alter table shop.gemini_outputs enable row level security;
revoke all on shop.gemini_mode, shop.gemini_tasks, shop.gemini_outputs from public, anon, authenticated, service_role;
grant select on shop.gemini_mode, shop.gemini_tasks, shop.gemini_outputs to service_role;

/* ---------- mudar o modo ou o teto ---------- */
create or replace function shop.gemini_mode_set(p_actor text, p_active boolean default null, p_daily int default null, p_tasks int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cur shop.gemini_mode;
  nxt shop.gemini_mode;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  select * into cur from shop.gemini_mode order by id desc limit 1;
  nxt.active := coalesce(p_active, cur.active, false);
  nxt.daily_cap := coalesce(p_daily, cur.daily_cap, 4);
  nxt.task_cap := coalesce(p_tasks, cur.task_cap, 2);
  -- repetir o mesmo pedido não muda quem ligou nem quando
  if cur.id is not null and (nxt.active, nxt.daily_cap, nxt.task_cap) = (cur.active, cur.daily_cap, cur.task_cap) then
    return pg_catalog.to_jsonb(cur);
  end if;
  insert into shop.gemini_mode (active, daily_cap, task_cap, actor, note)
    values (nxt.active, nxt.daily_cap, nxt.task_cap, p_actor, p_note) returning * into nxt;
  return pg_catalog.to_jsonb(nxt);
end $$;

/* ---------- reuniões e presença: igual ao que era, com o teto configurável ---------- */
create or replace function shop.gemini_reserve(p_meeting text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Europe/Lisbon')::date;
  v_id uuid;
begin
  -- um pedido de cada vez: contar e gravar é uma operação só
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  if pg_catalog.left(p_meeting, 10) is distinct from v_day::text then
    return '{"ok":false,"motivo":"outro_dia"}'::jsonb;
  end if;
  if exists (select 1 from shop.gemini_calls where meeting = p_meeting) then
    return '{"ok":false,"motivo":"duplicada"}'::jsonb;
  end if;
  if (select count(*) from shop.gemini_calls where day = v_day)
     >= coalesce((select daily_cap from shop.gemini_mode order by id desc limit 1), 4) then
    return '{"ok":false,"motivo":"teto"}'::jsonb;
  end if;
  insert into shop.gemini_calls (day, meeting) values (v_day, p_meeting) returning id into v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Ganha as métricas da chamada. O código anterior, que não as envia, continua a funcionar.
drop function if exists shop.gemini_finish(uuid, text);
create or replace function shop.gemini_finish(p_id uuid, p_error text default null, p_metrics jsonb default null) returns void
language sql security definer set search_path = '' as $$
  update shop.gemini_calls
  set status = case when p_error is null then 'publicada' else 'erro' end, error_code = p_error, finished_at = now(),
      model = p_metrics ->> 'model', latency_ms = (p_metrics ->> 'latency_ms')::int,
      input_tokens = (p_metrics ->> 'input_tokens')::int, output_tokens = (p_metrics ->> 'output_tokens')::int,
      thought_tokens = (p_metrics ->> 'thought_tokens')::int
  where id = p_id and status = 'reservada';
$$;

/* ---------- meter uma tarefa já aprovada ---------- */
create or replace function shop.gemini_task_add(p_task jsonb, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  t shop.gemini_tasks;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(p_task -> 'type', p_task -> 'brief', p_task -> 'context', p_task -> 'product')::text, 'UTF8')), 'hex');
  select * into t from shop.gemini_tasks where key = p_task ->> 'key' or content_hash = v_hash order by (key = p_task ->> 'key') desc limit 1;
  if found then
    if t.content_hash <> v_hash then return '{"ok":false,"motivo":"id_usado"}'::jsonb; end if;
    return pg_catalog.jsonb_build_object('ok', true, 'repetida', true, 'id', t.id, 'key', t.key, 'state', t.state);
  end if;
  if p_task ->> 'type' = 'produto' and (
    exists (select 1 from shop.listings where slug = p_task -> 'product' ->> 'slug')
    or exists (select 1 from shop.gemini_tasks where product ->> 'slug' = p_task -> 'product' ->> 'slug' and state <> 'rejected')
  ) then return '{"ok":false,"motivo":"slug_usado"}'::jsonb; end if;
  insert into shop.gemini_tasks (key, content_hash, type, title, brief, context, product, approval_ref, added_by)
  values (p_task ->> 'key', v_hash, p_task ->> 'type', p_task ->> 'title', p_task -> 'brief', coalesce(p_task -> 'context', '[]'::jsonb),
          case when p_task ->> 'type' = 'produto' then p_task -> 'product' end, p_task ->> 'approval_ref', p_actor)
  returning * into t;
  return pg_catalog.jsonb_build_object('ok', true, 'repetida', false, 'id', t.id, 'key', t.key, 'state', t.state);
end $$;

/* ---------- uma tarefa parada a meio (servidor morto) não prende a fila ---------- */
create or replace function shop.gemini_task_sweep() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update shop.gemini_calls set status = 'erro', error_code = 'interrompida', finished_at = now()
    where status = 'reservada' and task_id in (select id from shop.gemini_tasks where state = 'running' and claimed_at < now() - interval '10 minutes');
  update shop.gemini_tasks set state = 'failed', finished_at = now(), reason = 'Interrompida: o servidor parou a meio.'
    where state = 'running' and claimed_at < now() - interval '10 minutes';
end $$;

/* ---------- reclamar a próxima tarefa e reservar a chamada, ou nada ---------- */
create or replace function shop.gemini_task_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Europe/Lisbon')::date;
  m shop.gemini_mode;
  t shop.gemini_tasks;
  v_call uuid;
  v_prev jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  perform shop.gemini_task_sweep();
  select * into m from shop.gemini_mode order by id desc limit 1;
  if m.active is not true then return '{"ok":false,"motivo":"desligado"}'::jsonb; end if;
  if exists (select 1 from shop.gemini_tasks where state = 'running') then return '{"ok":false,"motivo":"a_correr"}'::jsonb; end if;
  select * into t from shop.gemini_tasks where state = 'queued' and attempts < max_attempts order by queued_at, id limit 1 for update;
  if not found then return '{"ok":false,"motivo":"vazia"}'::jsonb; end if;
  if (select count(*) from shop.gemini_calls where day = v_day) >= m.daily_cap
     or (select count(*) from shop.gemini_calls where day = v_day and task_id is not null) >= m.task_cap then
    return pg_catalog.jsonb_build_object('ok', false, 'motivo', 'teto', 'daily_cap', m.daily_cap, 'task_cap', m.task_cap);
  end if;
  update shop.gemini_tasks set state = 'running', attempts = attempts + 1, claimed_at = now(), finished_at = null, reason = null
    where id = t.id returning * into t;
  insert into shop.gemini_calls (day, meeting, task_id) values (v_day, v_day::text || ' tarefa ' || t.id::text || ' ' || t.attempts::text, t.id)
    returning id into v_call;
  if t.redo_note is not null then
    select coalesce(output, pg_catalog.to_jsonb(raw)) into v_prev from shop.gemini_outputs where task_id = t.id order by attempt desc limit 1;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'call_id', v_call, 'task', pg_catalog.to_jsonb(t), 'previous', v_prev);
end $$;

/* ---------- guardar o resultado da chamada ---------- */
-- p_state: needs_review | blocked | failed | running (produto com texto válido, à espera dos ficheiros do servidor)
create or replace function shop.gemini_task_finish(p_call uuid, p_state text, p_error text, p_reason text, p_output jsonb, p_raw text, p_warnings jsonb, p_metrics jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare c shop.gemini_calls;
begin
  if p_state not in ('needs_review', 'blocked', 'failed', 'running') then raise exception 'estado inválido: %', p_state; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  select * into c from shop.gemini_calls where id = p_call and status = 'reservada' and task_id is not null;
  if not found then return false; end if;
  perform shop.gemini_finish(p_call, p_error, p_metrics);
  insert into shop.gemini_outputs (task_id, attempt, call_id, valid, output, raw, warnings)
    select c.task_id, t.attempts, c.id, p_output is not null, p_output, p_raw, coalesce(p_warnings, '[]'::jsonb)
    from shop.gemini_tasks t where t.id = c.task_id;
  update shop.gemini_tasks set state = p_state, reason = pg_catalog.left(p_reason, 1000), finished_at = case when p_state = 'running' then null else now() end
    where id = c.task_id and state = 'running';
  return true;
end $$;

/* ---------- guardar os ficheiros gerados pelo servidor, ou o motivo de não os haver ---------- */
create or replace function shop.gemini_task_files(p_task uuid, p_attempt int, p_files jsonb, p_error text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update shop.gemini_tasks set state = case when p_error is null then 'needs_review' else 'failed' end, reason = pg_catalog.left(p_error, 1000), finished_at = now()
    where id = p_task and attempts = p_attempt and state = 'running' and type = 'produto';
  if not found then return false; end if;
  update shop.gemini_outputs set files = p_files where task_id = p_task and attempt = p_attempt;
  return true;
end $$;

/* ---------- a decisão ---------- */
-- aprovar (com referência ao registo do Muse), rejeitar, refazer (gasta outra chamada) ou ficheiros (só volta a gerar, sem chamada)
create or replace function shop.gemini_task_review(p_task uuid, p_action text, p_actor text, p_ref text default null, p_note text default null, p_listing jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t shop.gemini_tasks;
  o shop.gemini_outputs;
  v_listing uuid;
begin
  if p_actor is null or p_actor not in ('muse', 'antonio') then raise exception 'só o Muse ou o António decidem'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  perform shop.gemini_task_sweep();
  select * into t from shop.gemini_tasks where id = p_task for update;
  if not found then return '{"ok":false,"motivo":"nao_existe"}'::jsonb; end if;
  select * into o from shop.gemini_outputs where task_id = t.id and attempt = t.attempts;

  if p_action = 'aprovar' then
    if t.state <> 'needs_review' then return '{"ok":false,"motivo":"estado"}'::jsonb; end if;
    if p_ref is null or pg_catalog.char_length(pg_catalog.btrim(p_ref)) < 5 then return '{"ok":false,"motivo":"sem_registo"}'::jsonb; end if;
    if t.type = 'produto' then
      if o.files is null or p_listing is null then return '{"ok":false,"motivo":"sem_ficheiros"}'::jsonb; end if;
      if exists (select 1 from shop.listings where slug = t.product ->> 'slug') then return '{"ok":false,"motivo":"slug_usado"}'::jsonb; end if;
      -- slug, preço e categoria vêm da ordem do Muse, nunca do Gemini
      insert into shop.listings (slug, price, taxonomy_id, niche, short_name, title, description, tags, format, image_drive_ids, deliverables, rationale, status)
      values (t.product ->> 'slug', (t.product ->> 'preco_eur')::numeric, (t.product ->> 'categoria_id')::int, t.product ->> 'nicho',
              p_listing ->> 'short_name', p_listing ->> 'title', p_listing ->> 'description',
              array(select pg_catalog.jsonb_array_elements_text(p_listing -> 'tags')), p_listing ->> 'format',
              array(select pg_catalog.jsonb_array_elements_text(p_listing -> 'images')), p_listing -> 'deliverables',
              'Fallback Gemini, tarefa ' || t.key || '. Ordem: ' || t.approval_ref || '. Revisão: ' || p_ref, 'ready')
      returning id into v_listing;
      if t.product ->> 'plano_id' is not null then
        update shop.plan_items set status = 'made', listing_id = v_listing, updated_at = now()
          where id = (t.product ->> 'plano_id')::uuid and listing_id is null;
      end if;
    end if;
    update shop.gemini_tasks set state = 'done', reviewed_at = now(), listing_id = v_listing where id = t.id;
  elsif p_action = 'rejeitar' then
    if t.state not in ('queued', 'needs_review', 'blocked', 'failed') then return '{"ok":false,"motivo":"estado"}'::jsonb; end if;
    update shop.gemini_tasks set state = 'rejected', reviewed_at = now(), reason = coalesce(pg_catalog.left(p_note, 1000), reason) where id = t.id;
  elsif p_action = 'refazer' then
    if t.state not in ('needs_review', 'blocked', 'failed') then return '{"ok":false,"motivo":"estado"}'::jsonb; end if;
    if t.attempts >= t.max_attempts then return '{"ok":false,"motivo":"tentativas"}'::jsonb; end if;
    update shop.gemini_tasks set state = 'queued', queued_at = now(), reviewed_at = now(), redo_note = p_note where id = t.id;
  elsif p_action = 'ficheiros' then
    if t.type <> 'produto' or t.state not in ('needs_review', 'failed') or o.valid is not true then return '{"ok":false,"motivo":"estado"}'::jsonb; end if;
    if exists (select 1 from shop.gemini_tasks where state = 'running') then return '{"ok":false,"motivo":"a_correr"}'::jsonb; end if;
    update shop.gemini_tasks set state = 'running', claimed_at = now(), reason = null where id = t.id;
    return pg_catalog.jsonb_build_object('ok', true, 'state', 'running');
  else
    raise exception 'ação inválida: %', p_action;
  end if;

  update shop.gemini_outputs set decision = p_action, decided_by = p_actor, decided_at = now(), decision_ref = p_ref, decision_note = p_note
    where task_id = t.id and attempt = t.attempts;
  return pg_catalog.jsonb_build_object('ok', true, 'listing_id', v_listing,
    'state', (select state from shop.gemini_tasks where id = t.id));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'gemini_mode_set(text,boolean,int,int,text)', 'gemini_reserve(text)', 'gemini_finish(uuid,text,jsonb)', 'gemini_task_add(jsonb,text)',
    'gemini_task_sweep()', 'gemini_task_claim()', 'gemini_task_finish(uuid,text,text,text,jsonb,text,jsonb,jsonb)',
    'gemini_task_files(uuid,int,jsonb,text)', 'gemini_task_review(uuid,text,text,text,text,jsonb)'
  ] loop
    execute format('revoke all on function shop.%s from public, anon, authenticated', f);
    execute format('grant execute on function shop.%s to service_role', f);
  end loop;
end $$;

/* ---------- Sala: mensagens automáticas da fila ---------- */
-- Gatilho novo "automatico": só o servidor, só como gemini, só reportes no Geral, sem chamar ninguém e sem responder a ninguém.
-- A API dos agentes não aceita este gatilho. client_id obrigatório: cada transição escreve no máximo uma mensagem.
alter table shop.team_messages drop constraint if exists team_messages_trigger_check;
alter table shop.team_messages add constraint team_messages_trigger_check check (trigger in ('humano', 'sync', 'chamado', 'automatico'));
alter table shop.team_messages drop constraint if exists team_auto_shape;
alter table shop.team_messages add constraint team_auto_shape check (
  trigger <> 'automatico'
  or (author = 'gemini' and kind = 'reporte' and channel = 'geral' and mentions = '{}' and reply_to is null and client_id is not null)
);
