import { db } from './db'

/**
 * Mini P&L mensal (ordem do António, 24/12/2026): transferido para o banco − custos pagos fora do Etsy.
 * As contas estão na vista shop.monthly_pnl_v, para o painel e os checkpoints lerem os mesmos números.
 */
export type Cost = { name: string; amount: number; currency: 'EUR' | 'USD'; eur: number; renews_on: string | null; source: string; note: string | null }
export type MonthlyPnl = {
  month: string
  ledger_read_at: string | null
  transferred_eur: number
  transfers: { at: string; eur: number }[]
  balance_eur: number
  costs_eur: number
  costs: Cost[]
  excluded: Pick<Cost, 'name' | 'amount' | 'currency' | 'note'>[]
  result_eur: number
  to_break_even_eur: number
  etsy_listing_fees_eur: number
  listings_published: number
  listings_renewed: number
  listings_renewed_by_sale: number
  etsy_sale_fees_eur: number
  etsy_ads_eur: number
}

export async function getMonthlyPnl(): Promise<{ pnl: MonthlyPnl | null; error?: string }> {
  const { data, error } = await db().from('monthly_pnl_v').select('*').maybeSingle()
  return error ? { pnl: null, error: error.message } : { pnl: data as MonthlyPnl | null }
}
