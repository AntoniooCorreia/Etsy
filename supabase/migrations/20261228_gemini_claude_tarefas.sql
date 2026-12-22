-- O Claude passa a poder METER tarefas na fila do Gemini (autorização do António e ok do Muse, 22/12/2026, 09:43 e 09:44).
-- Só isso: ligar o modo, mudar tetos e decidir resultados continuam só com o Muse ou o António (gemini_mode.actor,
-- gemini_outputs.decided_by e gemini_task_review não mudam). Aplica-se ANTES do deploy do código; o código anterior continua a funcionar.
--
-- Desfazer (depois de reverter o código; falha se já houver tarefas do Claude, que ficam como registo):
--   alter table shop.gemini_tasks drop constraint gemini_tasks_added_by_check;
--   alter table shop.gemini_tasks add constraint gemini_tasks_added_by_check check (added_by in ('muse', 'antonio'));

alter table shop.gemini_tasks drop constraint if exists gemini_tasks_added_by_check;
alter table shop.gemini_tasks add constraint gemini_tasks_added_by_check check (added_by in ('muse', 'antonio', 'claude'));
