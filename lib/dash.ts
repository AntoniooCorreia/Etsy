import { db } from './db'

/** Dados dos dashboards, agregados no Postgres (supabase/migrations/20261215_dashboards.sql). */

export type Overview = {
  kpis: {
    revenue_30: number; sales_30: number; revenue_prev_30: number; sales_prev_30: number
    revenue_365: number; sales_365: number; revenue_all: number; sales_all: number
    first_sale: string | null; last_sale: string | null
  }
  shop: { active: number; views: number; favorers: number; views_7d: number; favs_7d: number; synced_at: string | null }
  monthly: { m: string; revenue: number; sales: number }[]
  daily: { d: string; revenue: number; sales: number }[]
  views_daily: { d: string; views: number; favs: number }[]
  top: { listing_id: number; title: string; state: string | null; sales_90: number; revenue_90: number; sales: number; revenue: number; views: number | null; favorers: number | null }[]
  groups: { grp: 'novos' | 'antigos' | 'outros_recentes'; n: number; views_per_day: number; median_views_per_day: number; favs_avg: number; sales: number; revenue: number; zero_views: number; age_avg: number }[]
  ours: {
    id: string; name: string; status: string; created_at: string; price: number; cover: string | null; etsy_listing_id: number
    views: number | null; favorers: number | null; etsy_state: string | null; decision: string | null; score: number | null
    sales: number; revenue: number; views_7d: number | null
  }[]
  prune: { cut: number; watch: number; keep: number; protected: number; new: number; renew_off: number }
}

export type ListingDash = {
  inv: {
    listing_id: number; title: string; state: string; url: string | null; price: number; views: number; favorers: number
    created_at: string | null; ending_at: string | null; auto_renew: boolean; views_30d: number | null; score: number | null
    expected_revenue: number | null; decision: string | null; reason: string | null; protected: boolean; synced_at: string
  } | null
  views_daily: { d: string; views: number; favs: number }[]
  sales_monthly: { m: string; sales: number; revenue: number }[]
  sales: { count: number; revenue: number; first: string | null; last: string | null; sales_30: number }
  recent_sales: { at: string; qty: number; amount: number }[]
  shop: { median_views_per_day: number | null; fav_rate: number | null; cr: number | null }
}

export async function getOverview(): Promise<Overview> {
  const { data, error } = await db().rpc('dash_overview')
  if (error) throw new Error(error.message)
  const o = data as Overview
  // anúncios com menos de 7 dias ainda não têm fotografia antiga: as views de toda a vida são as da semana
  const weekAgo = Date.now() - 7 * 86_400_000
  for (const r of o.ours) if (r.views_7d == null && r.views != null && new Date(r.created_at).getTime() > weekAgo) r.views_7d = r.views
  return o
}

export async function getListingDash(listingId: number): Promise<ListingDash> {
  const { data, error } = await db().rpc('dash_listing', { p_listing_id: listingId })
  if (error) throw new Error(error.message)
  return data as ListingDash
}
