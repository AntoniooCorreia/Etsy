-- Mini P&L mensal (ordem do António, 24/12/2026): o que conta é o dinheiro TRANSFERIDO para o banco.
-- Só acrescenta: uma tabela e uma vista novas, nada do que existe muda.
--
-- business_costs = custos mensais pagos FORA do Etsy. As taxas do Etsy (anúncios, vendas, Etsy Ads) NÃO entram aqui:
-- o Etsy desconta-as do saldo antes de transferir, e a vista mostra-as à parte a partir do livro do Etsy Payments.
-- included = false regista uma exclusão decidida pelo António (o plano do Claude), para não voltar a entrar.
--
-- Desfazer (depois de reverter o código): drop view shop.monthly_pnl_v; drop table shop.business_costs;

create table if not exists shop.business_costs (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  amount numeric(10, 2) not null check (amount >= 0),
  currency text not null check (currency in ('EUR', 'USD')),
  usd_per_eur numeric(8, 4) check (usd_per_eur > 0),        -- câmbio de referência, só quando o valor não é em euros
  included boolean not null default true,
  starts_on date not null,                                  -- conta uma vez por mês, a partir do mês desta data
  ends_on date,                                             -- último dia em que ainda é cobrado; null = continua
  renews_on date,
  source text not null check (char_length(btrim(source)) between 2 and 300),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint business_costs_fx check ((currency = 'EUR') = (usd_per_eur is null)),
  constraint business_costs_dates check (ends_on is null or ends_on >= starts_on)
);

-- Uma linha: o mês que está no livro (UTC). Valores em euros. ledger_read_at diz de quando são os números do Etsy.
create or replace view shop.monthly_pnl_v with (security_invoker = true) as
with led as (
  select value, read_at, (value #>> '{book,from}')::timestamptz as from_at
  from shop.kpi_cache where key = 'ledger' and value ? 'book'
), mv as (
  select to_timestamp((m ->> 1)::bigint) as at, m ->> 2 as type, (m ->> 3)::int as cents
  from led, jsonb_array_elements(led.value -> 'moves') m
  where to_timestamp((m ->> 1)::bigint) >= led.from_at
), agg as (
  select
    coalesce(jsonb_agg(jsonb_build_object('at', at, 'eur', round(-cents / 100.0, 2)) order by at) filter (where type like 'DISBURSE%'), '[]') as transfers,
    count(*) filter (where type = 'listing') as listings_published,
    count(*) filter (where type = 'auto_renew_expired') as listings_renewed,
    count(*) filter (where type = 'renew_sold_auto') as listings_renewed_by_sale
  from mv
), costs as (
  select
    coalesce(sum(eur) filter (where included), 0) as total,
    coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', amount, 'currency', currency, 'eur', eur, 'renews_on', renews_on, 'source', source, 'note', note) order by name) filter (where included), '[]') as items,
    coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', amount, 'currency', currency, 'note', note) order by name) filter (where not included), '[]') as excluded
  from (
    select c.*, round(c.amount / coalesce(c.usd_per_eur, 1), 2) as eur
    from shop.business_costs c, led
    where date_trunc('month', c.starts_on::timestamp) <= (led.from_at at time zone 'UTC')
      and (c.ends_on is null or c.ends_on >= (led.from_at at time zone 'UTC')::date)
  ) x
), n as (
  select
    round(-(value #>> '{book,sums,transfers}')::numeric / 100, 2) as transferred_eur,
    round((value #>> '{book,closing}')::numeric / 100, 2) as balance_eur,
    round(-(value #>> '{book,sums,listings}')::numeric / 100, 2) as etsy_listing_fees_eur,
    round(-(value #>> '{book,sums,fees}')::numeric / 100, 2) as etsy_sale_fees_eur,
    round(-(value #>> '{book,sums,ads}')::numeric / 100, 2) as etsy_ads_eur
  from led
)
select
  (led.from_at at time zone 'UTC')::date as month,
  led.read_at as ledger_read_at,
  n.transferred_eur, agg.transfers, n.balance_eur,
  costs.total as costs_eur, costs.items as costs, costs.excluded,
  n.transferred_eur - costs.total as result_eur,
  greatest(costs.total - n.transferred_eur, 0) as to_break_even_eur,
  -- já descontadas do saldo pelo Etsy, com IVA: informação, nunca somar aos gastos
  n.etsy_listing_fees_eur, agg.listings_published, agg.listings_renewed, agg.listings_renewed_by_sale,
  n.etsy_sale_fees_eur, n.etsy_ads_eur
from led, n, agg, costs;

alter table shop.business_costs enable row level security;
revoke all on shop.business_costs, shop.monthly_pnl_v from public, anon, authenticated, service_role;
grant select on shop.business_costs, shop.monthly_pnl_v to service_role;

insert into shop.business_costs (name, amount, currency, usd_per_eur, included, starts_on, renews_on, source, note) values
  ('Google AI Pro (5 TB)', 21.99, 'EUR', null, true, '2026-12-18', '2027-01-18', 'Fatura da Apple de 18/12/2026, com IVA', null),
  ('Alura Basic', 11.99, 'USD', 1.0707, true, '2026-12-24', '2027-01-24', 'Billing do Alura visto pelo António/Muse a 24/12/2026; sem recibo no email', 'Euros convertidos ao câmbio de referência do BCE de 21/12/2026 (1,0707). O valor cobrado em euros não está verificado.'),
  ('Plano Claude', 20.00, 'EUR', null, false, '2026-12-01', null, 'Ordem do António de 24/12/2026, 16:22', 'EXCLUÍDO do P&L e do break-even: o António usa-o para outras coisas. Não voltar a incluir. A data de início é só a do registo.')
on conflict (name) do nothing;
