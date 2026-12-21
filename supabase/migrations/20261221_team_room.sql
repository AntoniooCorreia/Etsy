-- Sala da equipa: canal de conversa entre António, Muse, Claude e Gemini dentro do painel.
-- O chat é o CANAL; o registo do Muse continua a ser a fonte de verdade das aprovações.
--
-- Regras que a própria base de dados garante (a API e o painel repetem-nas, mas estas valem sempre):
--   * só se acrescenta: nenhuma mensagem é editada nem apagada (histórico auditável);
--   * só o António escreve com gatilho "humano"; os agentes escrevem só em "sync" ou "chamado";
--   * "aprovacao" e "corte" só podem vir do Muse (revisão do Muse, 21/12);
--   * "alteracao" leva sempre antes / depois / porquê, texto de 1 a 500 caracteres, sem outros campos
--     (regra "ALTERAÇÃO AO PAINEL" de 21/12); "details" é um objeto de no máximo 2000 caracteres;
--   * um relatório de sync por agente por sync (autor, sync_slot);
--   * uma resposta "chamado" aponta para a mensagem que chamou, tem profundidade 1 e cada agente
--     responde no máximo uma vez a cada chamada: não há respostas em cadeia entre agentes.
--
-- Desfazer: drop table shop.team_presence_events; drop table shop.team_presence; drop table shop.team_messages;
--           drop function shop.team_messages_append_only(); drop function shop.team_messages_check_call();
--           delete from shop.settings where key = 'team_room';

create table if not exists shop.team_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('geral', 'aprovacoes', 'alteracoes')),
  author text not null check (author in ('antonio', 'muse', 'claude', 'gemini')),
  kind text not null check (kind in ('reporte', 'aprovacao', 'corte', 'alteracao', 'pergunta', 'nota')),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  mentions text[] not null default '{}',               -- @muse, @claude, @gemini, @antonio lidos do texto
  ref_type text check (ref_type in ('produto', 'tarefa', 'anuncio', 'plano', 'pr', 'outro')),
  ref_id text check (ref_id is null or char_length(ref_id) between 1 and 200),
  details jsonb,                                       -- p.ex. {antes, depois, porque} numa alteração
  trigger text not null check (trigger in ('humano', 'sync', 'chamado')),
  sync_slot text,                                      -- ex.: '2026-12-21 19:30' (hora de Lisboa)
  reply_to uuid references shop.team_messages (id),
  depth int not null default 0 check (depth between 0 and 1),
  client_id text check (client_id is null or char_length(client_id) between 1 and 100), -- idempotência
  created_at timestamptz not null default now(),

  constraint team_ref_pair check ((ref_type is null) = (ref_id is null)),
  constraint team_human_is_antonio check ((author = 'antonio') = (trigger = 'humano')),
  constraint team_decisions_by_muse check (kind not in ('aprovacao', 'corte') or author = 'muse'),
  constraint team_details_small check (details is null or coalesce(jsonb_typeof(details) = 'object' and char_length(details::text) <= 2000, false)),
  constraint team_change_has_before_after_why check (
    -- coalesce: um campo em falta dá NULL, e um CHECK com NULL deixaria passar
    kind <> 'alteracao' or coalesce(
      jsonb_typeof(details -> 'antes') = 'string' and char_length(btrim(details ->> 'antes')) between 1 and 500
      and jsonb_typeof(details -> 'depois') = 'string' and char_length(btrim(details ->> 'depois')) between 1 and 500
      and jsonb_typeof(details -> 'porque') = 'string' and char_length(btrim(details ->> 'porque')) between 1 and 500
      and details - 'antes' - 'depois' - 'porque' = '{}'::jsonb,
      false
    )
  ),
  constraint team_call_reply_shape check (
    (trigger = 'chamado' and reply_to is not null and depth = 1)
    or (trigger <> 'chamado' and depth = 0)
  ),
  constraint team_sync_has_slot check ((trigger = 'sync') = (sync_slot is not null))
);

create index if not exists team_messages_channel on shop.team_messages (channel, created_at desc);
create index if not exists team_messages_author on shop.team_messages (author, created_at desc);
create index if not exists team_messages_mentions on shop.team_messages using gin (mentions);
-- cada agente responde no máximo uma vez a cada chamada
create unique index if not exists team_messages_one_reply on shop.team_messages (reply_to, author) where trigger = 'chamado';
-- um relatório de sync por agente por sync (não duplica relatórios)
create unique index if not exists team_messages_one_sync on shop.team_messages (author, sync_slot) where trigger = 'sync';
-- o mesmo pedido repetido (rede, timeout) não duplica a mensagem
create unique index if not exists team_messages_client_id on shop.team_messages (author, client_id) where client_id is not null;

-- Só de acréscimo: nem a service role edita ou apaga mensagens.
create or replace function shop.team_messages_append_only() returns trigger language plpgsql set search_path = shop, public as $$
begin
  raise exception 'shop.team_messages só aceita novas mensagens (sem editar nem apagar)';
end $$;
drop trigger if exists team_messages_no_update on shop.team_messages;
create trigger team_messages_no_update before update or delete on shop.team_messages
  for each row execute function shop.team_messages_append_only();
drop trigger if exists team_messages_no_truncate on shop.team_messages;
create trigger team_messages_no_truncate before truncate on shop.team_messages
  for each statement execute function shop.team_messages_append_only();

-- Travão anti-ciclo: um agente só responde "chamado" a uma mensagem de profundidade 0 que o menciona
-- e que não é dele. A resposta fica com profundidade 1 e não pode chamar ninguém de volta em cadeia:
-- uma menção dentro de uma resposta só é atendida no próximo sync (ou pelo António).
create or replace function shop.team_messages_check_call() returns trigger language plpgsql set search_path = shop, public as $$
declare p record;
begin
  if new.trigger <> 'chamado' then return new; end if;
  select author, depth, mentions into p from shop.team_messages where id = new.reply_to;
  if not found then raise exception 'chamada inexistente'; end if;
  if p.depth <> 0 then raise exception 'anti-ciclo: não se responde a uma resposta de agente'; end if;
  if p.author = new.author then raise exception 'anti-ciclo: um agente não se chama a si próprio'; end if;
  if not (new.author = any (p.mentions)) then raise exception 'anti-ciclo: % não foi chamado nessa mensagem', new.author; end if;
  return new;
end $$;
drop trigger if exists team_messages_call_check on shop.team_messages;
create trigger team_messages_call_check before insert on shop.team_messages
  for each row execute function shop.team_messages_check_call();

-- Ninguém de fora lê nem escreve diretamente: só o servidor do motor (service role).
alter table shop.team_messages enable row level security;
revoke all on shop.team_messages from anon, authenticated;
grant select, insert on shop.team_messages to service_role;

-- Estado de cada agente no Office (Alter Ego HQ). Só muda quando o próprio agente o comunica pela API
-- (POST /api/sala/estado); o painel não inventa estados: sem sinal recente mostra "parado · sem sinal".
-- Desfazer: drop table shop.team_presence_events; drop table shop.team_presence;
create table if not exists shop.team_presence (
  agent text primary key check (agent in ('muse', 'claude', 'gemini')),
  state text not null check (state in ('a_trabalhar', 'a_rever', 'em_reuniao', 'parado')),
  task text check (task is null or char_length(task) <= 200),   -- o que está a fazer, em poucas palavras
  ref_type text check (ref_type in ('produto', 'tarefa', 'anuncio', 'plano', 'pr', 'outro')),
  ref_id text check (ref_id is null or char_length(ref_id) between 1 and 200),
  updated_at timestamptz not null default now(),
  constraint team_presence_ref_pair check ((ref_type is null) = (ref_id is null))
);
alter table shop.team_presence enable row level security;
revoke all on shop.team_presence from anon, authenticated;
grant select, insert, update on shop.team_presence to service_role;

-- Cada mudança de estado fica registada: serve o teto por hora (POST /api/sala/estado) e a auditoria.
create table if not exists shop.team_presence_events (
  id bigint generated always as identity primary key,
  agent text not null check (agent in ('muse', 'claude', 'gemini')),
  state text not null check (state in ('a_trabalhar', 'a_rever', 'em_reuniao', 'parado')),
  task text check (task is null or char_length(task) <= 200),
  at timestamptz not null default now()
);
create index if not exists team_presence_events_agent on shop.team_presence_events (agent, at desc);
alter table shop.team_presence_events enable row level security;
revoke all on shop.team_presence_events from anon, authenticated;
grant select, insert on shop.team_presence_events to service_role;
