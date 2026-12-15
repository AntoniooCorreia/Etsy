import { db } from './db'
import type { ListingStatus } from './listings'

/** Programação semanal de produtos (shop.plan_items), escrita pela pesquisa de segunda e atualizada pelo lote diário. */

export type PlanItem = {
  id: string
  week_start: string
  day: string
  position: number
  name: string
  format: string | null
  price_min: number | null
  price_max: number | null
  score: number | null
  niche_score: number | null
  searches_month: number | null
  niche_sales_month: number | null
  competitors: number | null
  expected_views_30d: number | null
  expected_sales_30d: number | null
  evidence: string | null
  status: 'planned' | 'made' | 'skipped' | 'replaced'
  note: string | null
  listing: { id: string; short_name: string | null; title: string; status: ListingStatus; etsy_listing_id: number | null; expectation: string | null; created_at: string } | null
  stats?: { views: number; favorers: number } | null
}

const DAY = 86_400_000

/** Data de hoje em Lisboa (AAAA-MM-DD). */
export const todayLisbon = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' })

/** Segunda-feira da semana de uma data AAAA-MM-DD. */
export function mondayOf(isoDay: string) {
  const d = new Date(`${isoDay}T12:00:00Z`)
  const wd = (d.getUTCDay() + 6) % 7 // 0 = segunda
  return new Date(d.getTime() - wd * DAY).toISOString().slice(0, 10)
}

export const addDays = (isoDay: string, n: number) => new Date(new Date(`${isoDay}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10)

export async function getWeekPlan(weekStart: string) {
  const end = addDays(weekStart, 6)
  const { data, error } = await db()
    .from('plan_items')
    .select('*, listing:listings(id,short_name,title,status,etsy_listing_id,expectation,created_at)')
    .gte('day', weekStart)
    .lte('day', end)
    .order('day')
    .order('position')
  if (error) throw new Error(error.message)
  const items = (data ?? []) as PlanItem[]

  // números reais do Etsy para os produtos já feitos
  const ids = items.map((i) => i.listing?.etsy_listing_id).filter((x): x is number => !!x)
  if (ids.length) {
    const { data: inv } = await db().from('inventory').select('listing_id,views,favorers').in('listing_id', ids)
    const byId = new Map((inv ?? []).map((r) => [Number(r.listing_id), { views: r.views as number, favorers: r.favorers as number }]))
    for (const i of items) i.stats = i.listing?.etsy_listing_id ? byId.get(i.listing.etsy_listing_id) ?? null : null
  }
  return items
}

/** Semanas que têm plano (para navegar entre elas). */
export async function plannedWeeks() {
  const { data } = await db().from('plan_items').select('week_start').order('week_start', { ascending: false }).limit(500)
  return [...new Set((data ?? []).map((r) => r.week_start as string))]
}
