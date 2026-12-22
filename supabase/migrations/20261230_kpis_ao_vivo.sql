-- KPIs ao vivo: última leitura do Etsy partilhada por todos os espectadores, e marca de "vencedor" nos anúncios.
-- Só acrescenta: uma tabela nova e três colunas vazias em shop.inventory. Aplica-se ANTES do deploy do código.
--
-- shop.kpi_cache tem uma linha por fonte (orders, shop, tracked, listings) e uma linha "lock":
-- quem conseguir passar next_at da linha "lock" para a frente é o único a falar com o Etsy (ver lib/kpis-live.ts).
-- Não guarda dados de compradores: só id, data, valores e anúncios de cada encomenda.
--
-- Desfazer (depois de reverter o código):
--   drop table shop.kpi_cache;
--   alter table shop.inventory drop column winner_at, drop column winner_by, drop column winner_note;

create table if not exists shop.kpi_cache (
  key text primary key check (key in ('lock', 'orders', 'shop', 'tracked', 'listings')),
  value jsonb,
  changed_at timestamptz,                       -- quando o valor mudou (serve de versão)
  read_at timestamptz,                          -- última leitura do Etsy com sucesso
  tried_at timestamptz,                         -- última tentativa; na linha "lock" identifica o dono
  next_at timestamptz not null default now(),   -- antes disto ninguém volta a ler esta fonte
  failures int not null default 0,
  error text
);
insert into shop.kpi_cache (key) values ('lock'), ('orders'), ('shop'), ('tracked'), ('listings') on conflict do nothing;

alter table shop.kpi_cache enable row level security;
revoke all on shop.kpi_cache from public, anon, authenticated, service_role;
grant select, update on shop.kpi_cache to service_role;

-- vencedor apontado pela equipa: vazio = não apontado. A leitura diária do Etsy não toca nestas colunas.
alter table shop.inventory
  add column if not exists winner_at timestamptz,
  add column if not exists winner_by text check (winner_by in ('muse', 'antonio')),
  add column if not exists winner_note text check (char_length(winner_note) <= 200);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inventory_winner_shape') then
    alter table shop.inventory add constraint inventory_winner_shape check ((winner_at is null) = (winner_by is null) and (winner_at is not null or winner_note is null));
  end if;
end $$;
create index if not exists inventory_winners on shop.inventory (winner_at) where winner_at is not null;
