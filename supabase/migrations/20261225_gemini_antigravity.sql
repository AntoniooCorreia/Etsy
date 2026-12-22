-- Marcação do Gemini quando trabalha via Antigravity (feita pelo Muse ou pelo António, nunca por outro agente).
-- Só acrescenta colunas opcionais; as linhas existentes ficam iguais e o código anterior continua a funcionar.
--
-- Desfazer (depois de reverter o código):
--   alter table shop.team_presence drop column origin, drop column set_by, drop column expires_at;
--   alter table shop.team_presence_events drop column origin, drop column set_by;
alter table shop.team_presence
  add column if not exists origin text,
  add column if not exists set_by text,
  add column if not exists expires_at timestamptz;   -- sem renovação até esta hora, o Office mostra "sem sinal"
alter table shop.team_presence drop constraint if exists team_presence_external;
alter table shop.team_presence add constraint team_presence_external check (
  (origin is null and set_by is null and expires_at is null)
  or (agent = 'gemini' and coalesce(origin = 'antigravity' and set_by in ('muse', 'antonio'), false) and expires_at is not null)
);

-- auditoria: quem marcou, o quê e quando (nas mudanças comunicadas pelo próprio agente fica vazio)
alter table shop.team_presence_events
  add column if not exists origin text,
  add column if not exists set_by text;
alter table shop.team_presence_events drop constraint if exists team_presence_events_external;
alter table shop.team_presence_events add constraint team_presence_events_external check (
  (origin is null and set_by is null)
  or (agent = 'gemini' and coalesce(origin = 'antigravity' and set_by in ('muse', 'antonio'), false))
);
