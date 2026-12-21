import { db } from './db'

/**
 * Custos por produto (regras de 17/12/2026): taxas acumuladas desde a publicação.
 * Fonte: vista shop.product_log_v (um registo por produto do motor) + shop.sales.
 *  - Taxa de anúncio: $0.20 ao publicar, +$0.20 em cada renovação automática (a cada 4 meses)
 *    e +$0.20 por cada unidade vendida (o Etsy renova o anúncio a cada venda).
 *  - Comissão de venda: 6,5% do valor vendido (shop.sales, em EUR). Estimativa: não inclui
 *    o processamento de pagamento nem anúncios pagos, que o Etsy cobra à parte.
 */
export const LISTING_FEE_USD = 0.2
export const TRANSACTION_RATE = 0.065
const RENEW_DAYS = 120
const PUBLISHED = new Set(['active', 'inactive', 'sold_out', 'expired', 'archived'])

export type CostRow = {
  slug: string
  short_name: string
  etsy_listing_id: number | null
  status: string
  published_on: string | null
  age_days: number
  sales: number
  revenue_eur: number
  renewals: number
  listing_fees_usd: number
  transaction_fees_eur: number
  views: number
}

type LogRow = {
  slug: string
  short_name: string
  etsy_listing_id: number | null
  status: string
  published_on: string | null
  age_days: number | null
  sales_now: number | null
  views_now: number | null
}

/**
 * Anúncios ativos do motor que não estão no registo (shop.product_log). Sem registo não entram nos custos,
 * por isso o painel mostra-os como alerta em vez de os esconder (auditoria do Muse, 21/12/2026).
 */
async function missingFromLog(): Promise<string[]> {
  const [{ data: active }, { data: logged }] = await Promise.all([
    db().from('listings').select('id,slug').eq('status', 'active').not('etsy_listing_id', 'is', null),
    db().from('product_log').select('listing_id'),
  ])
  const inLog = new Set((logged ?? []).map((r) => r.listing_id as string))
  return (active ?? []).filter((l) => !inLog.has(l.id as string)).map((l) => l.slug as string)
}

export async function getCosts(): Promise<{ rows: CostRow[]; error?: string; missing: string[] }> {
  const { data, error } = await db()
    .from('product_log_v')
    .select('slug,short_name,etsy_listing_id,status,published_on,age_days,sales_now,views_now')
    .order('published_on', { ascending: false, nullsFirst: false })
  if (error) return { rows: [], error: error.message, missing: [] }
  const missing = await missingFromLog()
  const log = (data ?? []) as LogRow[]
  const ids = log.map((r) => r.etsy_listing_id).filter((x): x is number => !!x)
  const revenue = new Map<number, number>()
  if (ids.length) {
    // páginas de 1000 (limite do PostgREST), até não vir mais nada
    const PAGE = 1000
    for (let from = 0; ; from += PAGE) {
      const { data: sales, error: salesError } = await db()
        .from('sales')
        .select('transaction_id,listing_id,amount')
        .in('listing_id', ids)
        .order('transaction_id')
        .range(from, from + PAGE - 1)
      if (salesError) return { rows: [], error: `vendas: ${salesError.message}`, missing }
      const page = (sales ?? []) as { listing_id: number; amount: number | null }[]
      for (const s of page) revenue.set(s.listing_id, (revenue.get(s.listing_id) ?? 0) + Number(s.amount ?? 0))
      if (page.length < PAGE) break
    }
  }
  const rows = log.map((r): CostRow => {
    // ativo conta sempre como publicado, mesmo sem data no registo
    const published = r.status === 'active' || (PUBLISHED.has(r.status) && !!r.published_on)
    const age = Number(r.age_days ?? 0)
    const sales = Number(r.sales_now ?? 0)
    // só os ativos renovam sozinhos; inativos, expirados e arquivados ficam com a taxa inicial e as vendas
    const renewals = published && r.status === 'active' ? Math.floor(age / RENEW_DAYS) : 0
    const rev = r.etsy_listing_id ? revenue.get(r.etsy_listing_id) ?? 0 : 0
    return {
      slug: r.slug,
      short_name: r.short_name,
      etsy_listing_id: r.etsy_listing_id,
      status: r.status,
      published_on: r.published_on,
      age_days: age,
      sales,
      revenue_eur: rev,
      renewals,
      listing_fees_usd: published ? LISTING_FEE_USD * (1 + renewals + sales) : 0,
      transaction_fees_eur: rev * TRANSACTION_RATE,
      views: Number(r.views_now ?? 0),
    }
  })
  return { rows, missing }
}
