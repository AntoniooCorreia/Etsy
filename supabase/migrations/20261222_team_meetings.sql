-- Reuniões no Office (ordem do António, 21/12/2026 23:02): as reuniões diárias são dois dos syncs já
-- existentes, 06:30 (abertura do dia) e 20:30 (checkpoint e fecho), com canal próprio "reunioes".
--   * cada mensagem do canal reunioes pertence a uma reunião ("AAAA-MM-DD 06:30" ou "… 20:30");
--   * os agentes só falam no sync da própria reunião e uma vez por reunião (sem respostas em cadeia);
--   * o Muse fala uma vez com o tipo "resumo": orientação + decisões registadas (details.decisoes);
--   * o António pode escrever em qualquer reunião (gatilho humano), sem limite.
-- Aplica-se depois de 20261221_team_room.sql. Nada é apagado nem editado (a tabela continua só de acréscimo).
--
-- Desfazer (só se o canal ainda não tiver mensagens):
--   drop view shop.team_meetings_v;
--   alter table shop.team_messages drop constraint team_meeting_shape, drop constraint team_summary_by_muse,
--     drop column meeting;  -- e repor as constraints de canal/tipo/decisões da migração anterior

alter table shop.team_messages add column if not exists meeting text;

alter table shop.team_messages drop constraint if exists team_messages_channel_check;
alter table shop.team_messages add constraint team_messages_channel_check
  check (channel in ('geral', 'aprovacoes', 'alteracoes', 'reunioes'));

alter table shop.team_messages drop constraint if exists team_messages_kind_check;
alter table shop.team_messages add constraint team_messages_kind_check
  check (kind in ('reporte', 'aprovacao', 'corte', 'alteracao', 'pergunta', 'nota', 'resumo'));

-- aprovação, corte e resumo de reunião: só o Muse
alter table shop.team_messages drop constraint if exists team_decisions_by_muse;
alter table shop.team_messages add constraint team_decisions_by_muse
  check (kind not in ('aprovacao', 'corte', 'resumo') or author = 'muse');

-- forma de uma mensagem de reunião
alter table shop.team_messages drop constraint if exists team_meeting_shape;
alter table shop.team_messages add constraint team_meeting_shape check (
  ((channel = 'reunioes') = (meeting is not null))
  and (meeting is null or meeting ~ '^\d{4}-\d{2}-\d{2} (06:30|20:30)$')
  -- um agente só fala na reunião no sync dessa reunião
  and (channel <> 'reunioes' or author = 'antonio' or (trigger = 'sync' and sync_slot = meeting))
);

-- o resumo é do canal reunioes e leva as decisões (texto 1..1500, sem outros campos)
alter table shop.team_messages drop constraint if exists team_summary_by_muse;
alter table shop.team_messages add constraint team_summary_by_muse check (
  kind <> 'resumo' or coalesce(
    channel = 'reunioes'
    and jsonb_typeof(details -> 'decisoes') = 'string'
    and char_length(btrim(details ->> 'decisoes')) between 1 and 1500
    and details - 'decisoes' = '{}'::jsonb,
    false
  )
);

-- cada agente fala uma vez por reunião (o António não tem limite)
create unique index if not exists team_messages_one_per_meeting on shop.team_messages (author, meeting)
  where meeting is not null and author <> 'antonio';
create index if not exists team_messages_meeting on shop.team_messages (meeting, created_at) where meeting is not null;

-- Lista de reuniões para o Office: participantes, n.º de mensagens, resumo e decisões do Muse.
create or replace view shop.team_meetings_v with (security_invoker = true) as
select
  m.meeting,
  min(m.created_at) as started_at,
  max(m.created_at) as ended_at,
  array_agg(distinct m.author order by m.author) as participants,
  count(*)::int as messages,
  (array_agg(m.body order by m.created_at desc) filter (where m.kind = 'resumo'))[1] as summary,
  (array_agg(m.details ->> 'decisoes' order by m.created_at desc) filter (where m.kind = 'resumo'))[1] as decisions
from shop.team_messages m
where m.meeting is not null
group by m.meeting;

revoke all on shop.team_meetings_v from anon, authenticated;
grant select on shop.team_meetings_v to service_role;

-- Revisão do Muse (21/12 23:15): o default ACL do Supabase deu ao service_role também UPDATE/DELETE/TRUNCATE.
-- As tabelas são só de acréscimo (os triggers já bloqueiam); retira-se também a permissão.
revoke update, delete, truncate on shop.team_messages from service_role;
revoke update, delete, truncate on shop.team_presence_events from service_role;
revoke insert, update, delete, truncate on shop.team_meetings_v from service_role;
