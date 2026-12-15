-- Dashboards do painel: tudo agregado no Postgres numa só ida à base de dados.
-- Views por dia = diferença entre fotografias diárias consecutivas (shop.inventory_views guarda o total acumulado).

create or replace function shop.dash_overview()
returns jsonb
language sql
stable
set search_path = shop, public
as $$
with
daily_views as (
  select v.day, sum(greatest(0, v.views - p.views))::int as views, sum(greatest(0, v.favorers - p.favorers))::int as favs
  from inventory_views v
  join inventory_views p on p.listing_id = v.listing_id and p.day = v.day - 1
  group by v.day
),
ours as (
  select l.id, l.slug, coalesce(l.short_name, split_part(l.title, ',', 1)) as name, l.status, l.created_at, l.price,
         l.image_drive_ids[1] as cover, l.etsy_listing_id
  from listings l where l.etsy_listing_id is not null
),
sales_by_listing as (
  select listing_id, sum(quantity)::int as sales, sum(amount)::numeric as revenue,
         sum(quantity) filter (where sold_at > now() - interval '30 days')::int as sales_30,
         sum(amount) filter (where sold_at > now() - interval '30 days')::numeric as revenue_30,
         sum(amount) filter (where sold_at > now() - interval '90 days')::numeric as revenue_90,
         sum(quantity) filter (where sold_at > now() - interval '90 days')::int as sales_90
  from sales group by listing_id
),
active as (
  select i.*, greatest(1, extract(epoch from now() - i.created_at) / 86400) as age_days
  from inventory i where i.state = 'active'
),
groups as (
  select case when o.id is not null then 'novos' when a.created_at > now() - interval '30 days' then 'outros_recentes' else 'antigos' end as grp,
         a.views, a.favorers, a.age_days, coalesce(s.sales, 0) as sales, coalesce(s.revenue, 0) as revenue, coalesce(s.sales_30, 0) as sales_30
  from active a
  left join ours o on o.etsy_listing_id = a.listing_id
  left join sales_by_listing s on s.listing_id = a.listing_id
)
select jsonb_build_object(
  'kpis', (select jsonb_build_object(
      'revenue_30', coalesce(sum(amount) filter (where sold_at > now() - interval '30 days'), 0),
      'sales_30', coalesce(sum(quantity) filter (where sold_at > now() - interval '30 days'), 0),
      'revenue_prev_30', coalesce(sum(amount) filter (where sold_at <= now() - interval '30 days' and sold_at > now() - interval '60 days'), 0),
      'sales_prev_30', coalesce(sum(quantity) filter (where sold_at <= now() - interval '30 days' and sold_at > now() - interval '60 days'), 0),
      'revenue_365', coalesce(sum(amount) filter (where sold_at > now() - interval '365 days'), 0),
      'sales_365', coalesce(sum(quantity) filter (where sold_at > now() - interval '365 days'), 0),
      'revenue_all', coalesce(sum(amount), 0),
      'sales_all', coalesce(sum(quantity), 0),
      'first_sale', min(sold_at),
      'last_sale', max(sold_at)
    ) from sales),
  'shop', (select jsonb_build_object(
      'active', count(*),
      'views', coalesce(sum(views), 0),
      'favorers', coalesce(sum(favorers), 0),
      'views_7d', (select coalesce(sum(views), 0) from daily_views where day > current_date - 7),
      'favs_7d', (select coalesce(sum(favs), 0) from daily_views where day > current_date - 7),
      'synced_at', max(synced_at)
    ) from active),
  'monthly', (select coalesce(jsonb_agg(jsonb_build_object('m', to_char(m, 'YYYY-MM'), 'revenue', coalesce(r, 0), 'sales', coalesce(q, 0)) order by m), '[]')
      from (
        select gs as m, sum(s.amount) as r, sum(s.quantity) as q
        from generate_series(date_trunc('month', now()) - interval '23 months', date_trunc('month', now()), interval '1 month') gs
        left join sales s on date_trunc('month', s.sold_at) = gs
        group by gs
      ) x),
  'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'revenue', coalesce(r, 0), 'sales', coalesce(q, 0)) order by d), '[]')
      from (
        select gs::date as d, sum(s.amount) as r, sum(s.quantity) as q
        from generate_series(current_date - 89, current_date, interval '1 day') gs
        left join sales s on s.sold_at::date = gs::date
        group by gs
      ) x),
  'views_daily', (select coalesce(jsonb_agg(jsonb_build_object('d', day, 'views', views, 'favs', favs) order by day), '[]') from daily_views),
  'top', (select coalesce(jsonb_agg(t order by t.revenue_90 desc), '[]') from (
      select s.listing_id, coalesce(i.title, '(anúncio já não está ativo)') as title, i.state, s.sales_90, s.revenue_90, s.sales, s.revenue, i.views, i.favorers
      from sales_by_listing s left join inventory i on i.listing_id = s.listing_id
      where s.revenue_90 > 0 order by s.revenue_90 desc limit 10) t),
  'groups', (select coalesce(jsonb_agg(g), '[]') from (
      select grp, count(*) as n,
             round(avg(views / age_days)::numeric, 2) as views_per_day,
             round(percentile_cont(0.5) within group (order by views / age_days)::numeric, 2) as median_views_per_day,
             round(avg(favorers)::numeric, 2) as favs_avg,
             sum(sales)::int as sales, round(sum(revenue)::numeric, 2) as revenue,
             count(*) filter (where views = 0) as zero_views,
             round(avg(age_days)::numeric, 0) as age_avg
      from groups group by grp) g),
  'ours', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select o.id, o.name, o.status, o.created_at, o.price, o.cover, o.etsy_listing_id,
             i.views, i.favorers, i.state as etsy_state, i.decision, i.score,
             coalesce(s.sales, 0) as sales, coalesce(s.revenue, 0) as revenue,
             (select greatest(0, i.views - v.views) from inventory_views v where v.listing_id = o.etsy_listing_id and v.day <= current_date - 7 order by v.day desc limit 1) as views_7d
      from ours o left join inventory i on i.listing_id = o.etsy_listing_id left join sales_by_listing s on s.listing_id = o.etsy_listing_id) x),
  'prune', (select jsonb_build_object(
      'cut', count(*) filter (where decision = 'cut'),
      'watch', count(*) filter (where decision = 'watch'),
      'keep', count(*) filter (where decision = 'keep'),
      'protected', count(*) filter (where decision = 'protected'),
      'new', count(*) filter (where decision = 'new'),
      'renew_off', count(*) filter (where not auto_renew)
    ) from active)
);
$$;

create or replace function shop.dash_listing(p_listing_id bigint)
returns jsonb
language sql
stable
set search_path = shop, public
as $$
with
snap as (
  select v.day, greatest(0, v.views - p.views) as views, greatest(0, v.favorers - p.favorers) as favs
  from inventory_views v join inventory_views p on p.listing_id = v.listing_id and p.day = v.day - 1
  where v.listing_id = p_listing_id
),
shop_rate as (
  select percentile_cont(0.5) within group (order by views / greatest(1, extract(epoch from now() - created_at) / 86400)) as median_vpd,
         sum(favorers)::numeric / nullif(sum(views), 0) as fav_rate
  from inventory where state = 'active'
),
shop_sales as (
  select sum(s.quantity)::numeric / nullif((select sum(views) from inventory where state = 'active'), 0) as cr from sales s
  where s.listing_id in (select listing_id from inventory where state = 'active')
)
select jsonb_build_object(
  'inv', (select to_jsonb(i) from inventory i where i.listing_id = p_listing_id),
  'views_daily', (select coalesce(jsonb_agg(jsonb_build_object('d', day, 'views', views, 'favs', favs) order by day), '[]') from snap),
  'sales_monthly', (select coalesce(jsonb_agg(jsonb_build_object('m', to_char(m, 'YYYY-MM'), 'sales', coalesce(q, 0), 'revenue', coalesce(r, 0)) order by m), '[]')
      from (
        select gs as m, sum(s.quantity) as q, sum(s.amount) as r
        from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') gs
        left join sales s on s.listing_id = p_listing_id and date_trunc('month', s.sold_at) = gs
        group by gs
      ) x),
  'sales', (select jsonb_build_object('count', coalesce(sum(quantity), 0), 'revenue', coalesce(sum(amount), 0), 'first', min(sold_at), 'last', max(sold_at),
                                      'sales_30', coalesce(sum(quantity) filter (where sold_at > now() - interval '30 days'), 0))
            from sales where listing_id = p_listing_id),
  'recent_sales', (select coalesce(jsonb_agg(jsonb_build_object('at', sold_at, 'qty', quantity, 'amount', amount) order by sold_at desc), '[]')
      from (select * from sales where listing_id = p_listing_id order by sold_at desc limit 10) z),
  'shop', (select jsonb_build_object('median_views_per_day', round(median_vpd::numeric, 2), 'fav_rate', round(fav_rate, 4), 'cr', round((select cr from shop_sales), 4)) from shop_rate)
);
$$;

revoke all on function shop.dash_overview() from public, anon, authenticated;
revoke all on function shop.dash_listing(bigint) from public, anon, authenticated;
grant execute on function shop.dash_overview() to service_role;
grant execute on function shop.dash_listing(bigint) to service_role;
