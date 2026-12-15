-- Programação semanal de produtos: o que a pesquisa de segunda decidiu fabricar em cada dia
-- e o que se espera de cada produto. O lote diário liga cada linha ao anúncio que criou.

create table if not exists shop.plan_items (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,                 -- segunda-feira da semana do plano
  day date not null,                        -- dia em que o lote fabrica o produto
  position int not null,                    -- ordem no dia (1..10)
  name text not null,                       -- produto (em português, como no plano)
  format text,                              -- PDF, Google Sheets, Canva...
  price_min numeric,                        -- preço planeado (USD do plano)
  price_max numeric,
  score int,                                -- pontuação do gestor de produto (0-100, entra se >= 60)
  niche_score int,                          -- Niche Score ProfitTree (0-100)
  searches_month int,                       -- pesquisas/mês da keyword principal
  niche_sales_month int,                    -- vendas/mês no nicho (ProfitTree)
  competitors int,                          -- n.º de anúncios concorrentes
  expected_views_30d int,                   -- views esperadas aos 30 dias (estimativa nossa)
  expected_sales_30d numeric,               -- vendas esperadas aos 30 dias (estimativa nossa)
  evidence text,                            -- porquê: dados e anúncio-prova
  status text not null default 'planned' check (status in ('planned', 'made', 'skipped', 'replaced')),
  listing_id uuid references shop.listings (id) on delete set null,
  note text,
  source text,                              -- ficheiro do plano (ex.: pesquisa/plano-semana-2026-12-14.md)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (day, position)
);
create index if not exists plan_items_week on shop.plan_items (week_start, day, position);
create index if not exists plan_items_listing on shop.plan_items (listing_id);

alter table shop.plan_items enable row level security;
revoke all on shop.plan_items from anon, authenticated;
grant all on shop.plan_items to service_role;

-- mantém updated_at certo em qualquer update
create or replace function shop.touch_updated_at() returns trigger language plpgsql set search_path = shop, public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists plan_items_touch on shop.plan_items;
create trigger plan_items_touch before update on shop.plan_items for each row execute function shop.touch_updated_at();
