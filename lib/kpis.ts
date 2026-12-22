/**
 * Quadro de KPIs do Office: contas puras (sem rede nem base de dados), testadas em scripts/test-kpis.ts.
 *
 * Janelas iguais às das estatísticas do Etsy: dias em UTC, o dia de hoje conta.
 * Fonte das definições: Etsy Help, "Shop Stats Glossary" e "How to Use Etsy Stats for Your Shop".
 */

const DAY = 86_400_000

/** Uma encomenda (Etsy) ou uma transação (tabela shop.sales, plano B). Sem dados do comprador. */
export type Order = { id: number; at: string; revenue: number; discount?: number; mismatch?: boolean; /** impostos e portes pagos pelo comprador; ausentes = zero */ tax?: number; shipping?: number; items: { listing_id: number | null; qty: number }[] }
export type Source = 'etsy' | 'tabela'
export type Orders = { source: Source; readAt: string | null; from: string; orders: Order[]; error?: string }

/** Janela [from, to[ em ISO, com o rótulo de datas que aparece no quadro. */
export type Window = { from: string; to: string; label: string }
export type Totals = { orders: number; items: number; revenue: number; discount: number }
export type Metric = Totals & { window: Window }

export type MotorProduct = {
  id: string
  name: string
  listing_id: number
  published: string
  sales: number
  /** null = o Etsy ainda não deu este número (aparece "indisponível") */
  views: number | null
  favorers: number | null
  statsAt: string | null
}

export type OrderLine = { id: number; at: string; revenue: number; discount: number; items: { listing_id: number | null; name: string; qty: number }[] }

export type Board = {
  source: Source
  readAt: string | null
  error: string | null
  /** encomendas em que preço − desconto não dá o subtotal do Etsy */
  mismatches: number
  thisMonth: Metric
  prevMonth: Metric
  prevSame: Metric
  /** o mês anterior é mais curto do que os dias já passados deste mês: a comparação usa-o inteiro */
  prevSameCapped: boolean
  last30: Metric
  /** encomendas que contam nos 30 dias e não neste mês, e o contrário (só no dia 31) */
  only30: OrderLine[]
  onlyMonth: OrderLine[]
  ordersThisMonth: OrderLine[]
  monthly: (Metric & { key: string; partial: boolean })[]
  products: MotorProduct[]
}

const utc = (y: number, m: number, d = 1) => Date.UTC(y, m, d)
const MONTHS_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
// feito à mão: o mesmo texto no servidor e no browser, seja qual for a versão do Intl
export const dayMonth = (ms: number) => `${new Date(ms).getUTCDate()} ${MONTHS_PT[new Date(ms).getUTCMonth()]}`
export const monthName = (key: string) => `${MONTHS_PT[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`

/** Rótulo de uma janela [from, to[: o último dia é o que contém o instante anterior a "to". */
function win(from: number, to: number, label = `${dayMonth(from)} – ${dayMonth(to - 1)}`): Window {
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), label }
}

/** `until`: até quando há dados (a cópia diária acaba antes de agora); a comparação justa pára no mesmo ponto. */
export function windows(now: Date, until = now) {
  const t = now.getTime()
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const month = utc(y, m)
  const prev = utc(y, m - 1)
  const today = utc(y, m, now.getUTCDate())
  // mesmo tempo decorrido no mês anterior (mesmos dias e mesma hora), sem passar do fim desse mês
  const same = prev + Math.max(0, Math.min(t, until.getTime()) - month)
  const capped = same > month
  return {
    thisMonth: win(month, t + 1),
    prevMonth: win(prev, month),
    prevSame: win(prev, Math.min(same + 1, month)),
    prevSameCapped: capped,
    // hoje e os 29 dias anteriores
    last30: win(today - 29 * DAY, t + 1),
    before30: win(today - 59 * DAY, today - 29 * DAY),
  }
}

const inside = (o: Order, w: Window) => {
  const at = Date.parse(o.at)
  return at >= Date.parse(w.from) && at < Date.parse(w.to)
}

export function totals(orders: Order[], w: Window): Metric {
  const rows = orders.filter((o) => inside(o, w))
  return {
    window: w,
    orders: rows.length,
    items: rows.reduce((s, o) => s + o.items.reduce((n, i) => n + i.qty, 0), 0),
    revenue: Math.round(rows.reduce((s, o) => s + o.revenue, 0) * 100) / 100,
    discount: Math.round(rows.reduce((s, o) => s + (o.discount ?? 0), 0) * 100) / 100,
  }
}

/** Crescimento em %, ou null quando não há base (dividir por zero não é "+100%"). */
export function growth(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null
}

export function buildBoard(input: { now: Date; data: Orders; names: Map<number, string>; products: Omit<MotorProduct, 'sales'>[]; months?: number }): Board {
  const { now, data, names } = input
  const w = windows(now, data.source === 'tabela' && data.readAt ? new Date(data.readAt) : now)
  const line = (o: Order): OrderLine => ({
    id: o.id, at: o.at, revenue: o.revenue, discount: o.discount ?? 0,
    items: o.items.map((i) => ({ ...i, name: (i.listing_id && names.get(i.listing_id)) || 'Anúncio já não ativo' })),
  })
  const newest = [...data.orders].sort((a, b) => b.at.localeCompare(a.at))
  const sold = new Map<number, number>()
  for (const o of data.orders) for (const i of o.items) if (i.listing_id) sold.set(i.listing_id, (sold.get(i.listing_id) ?? 0) + i.qty)

  const monthly: Board['monthly'] = []
  for (let k = (input.months ?? 13) - 1; k >= 0; k--) {
    const from = utc(now.getUTCFullYear(), now.getUTCMonth() - k)
    const to = k === 0 ? now.getTime() + 1 : utc(now.getUTCFullYear(), now.getUTCMonth() - k + 1)
    monthly.push({ ...totals(data.orders, win(from, to)), key: new Date(from).toISOString().slice(0, 7), partial: k === 0 })
  }

  return {
    source: data.source,
    readAt: data.readAt,
    error: data.error ?? null,
    mismatches: data.orders.filter((o) => o.mismatch).length,
    thisMonth: totals(data.orders, w.thisMonth),
    prevMonth: totals(data.orders, w.prevMonth),
    prevSame: totals(data.orders, w.prevSame),
    prevSameCapped: w.prevSameCapped,
    last30: totals(data.orders, w.last30),
    only30: newest.filter((o) => inside(o, w.last30) && !inside(o, w.thisMonth)).map(line),
    onlyMonth: newest.filter((o) => inside(o, w.thisMonth) && !inside(o, w.last30)).map(line),
    ordersThisMonth: newest.filter((o) => inside(o, w.thisMonth)).map(line),
    monthly,
    products: input.products
      .map((p) => ({ ...p, sales: sold.get(p.listing_id) ?? 0 }))
      .sort((a, b) => b.sales - a.sales || (b.views ?? -1) - (a.views ?? -1) || (b.favorers ?? -1) - (a.favorers ?? -1) || a.name.localeCompare(b.name)),
  }
}

/* ---------- encomendas do Etsy ---------- */

type Money = { amount: number; divisor: number }
export type Receipt = {
  receipt_id: number
  status?: string
  is_paid?: boolean
  created_timestamp?: number
  create_timestamp?: number
  /** soma de preço × quantidade, sem impostos nem portes */
  total_price?: Money
  /** descontos da encomenda (não inclui portes grátis) */
  discount_amt?: Money
  /** total_price menos descontos, segundo o Etsy: serve para conferir a conta */
  subtotal?: Money
  /** pagos pelo comprador além do subtotal: sales tax, IVA, portes e embrulho */
  total_tax_cost?: Money
  total_vat_cost?: Money
  total_shipping_cost?: Money
  gift_wrap_price?: Money
  transactions?: { listing_id: number | null; quantity?: number }[]
}

const cents = (m: Money) => Math.round((m.amount / m.divisor) * 100)
// sem o campo, conta como sem desconto; a conferência com o subtotal apanha o erro se houver
const discountCents = (r: Receipt) => (r.discount_amt ? cents(r.discount_amt) : 0)

/**
 * Receita de uma encomenda = preço dos artigos (total_price) − descontos (discount_amt), sem portes nem impostos.
 * É a fórmula do Etsy: "sum Order Value, subtract Discounts Amount" (Help, "How Is Revenue in My Shop Stats Calculated?").
 * Confere com o subtotal do próprio Etsy; se não bater, `check` = false e o quadro avisa.
 */
export function orderRevenue(r: Receipt): { revenue: number; check: boolean } {
  if (!r.total_price) throw new Error(`Encomenda ${r.receipt_id} sem preço`)
  const net = cents(r.total_price) - discountCents(r)
  return { revenue: net / 100, check: !r.subtotal || cents(r.subtotal) === net }
}

/** Encomenda do Etsy → o mínimo para as contas. Canceladas, reembolsadas por inteiro e por pagar não contam. */
export function toOrder(r: Receipt): Order | null {
  if (/cancel|fully.?refunded/i.test(r.status ?? '') || r.is_paid === false) return null
  const at = r.created_timestamp ?? r.create_timestamp
  if (!at) throw new Error(`Encomenda ${r.receipt_id} sem data`)
  const { revenue, check } = orderRevenue(r)
  const paid = (...m: (Money | undefined)[]) => m.reduce((s, x) => s + (x ? cents(x) : 0), 0) / 100
  const tax = paid(r.total_tax_cost, r.total_vat_cost)
  const shipping = paid(r.total_shipping_cost, r.gift_wrap_price)
  return {
    id: r.receipt_id,
    at: new Date(at * 1000).toISOString(),
    revenue,
    discount: discountCents(r) / 100,
    ...(check ? {} : { mismatch: true }),
    ...(tax ? { tax } : {}),
    ...(shipping ? { shipping } : {}),
    items: (r.transactions ?? []).map((t) => ({ listing_id: t.listing_id ? Number(t.listing_id) : null, qty: t.quantity ?? 1 })),
  }
}
