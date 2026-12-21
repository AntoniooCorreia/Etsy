-- Chamada de presença do Gemini ("Chamar Gemini" no Office): usa o MESMO contador e o mesmo teto de 4 por dia.
-- A coluna "meeting" passa a aceitar também "AAAA-MM-DD chamada <id da mensagem que chamou>": cada chamada
-- só pode gastar uma vez a API. As funções gemini_reserve/gemini_finish não mudam.
--
-- Desfazer (se não houver linhas "chamada"; senão, apagá-las antes):
--   alter table shop.gemini_calls drop constraint gemini_calls_meeting_check;
--   alter table shop.gemini_calls add constraint gemini_calls_meeting_check check (meeting ~ '^\d{4}-\d{2}-\d{2} (06:30|20:30)$');
alter table shop.gemini_calls drop constraint if exists gemini_calls_meeting_check;
alter table shop.gemini_calls add constraint gemini_calls_meeting_check
  check (meeting ~ '^\d{4}-\d{2}-\d{2} (06:30|20:30|chamada [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$');
