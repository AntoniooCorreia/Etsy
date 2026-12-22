/**
 * Reconciliação do Etsy Payments: da receita do mês ao saldo, em cêntimos inteiros. Contas puras (sem rede nem base
 * de dados, sem IA), testadas em scripts/test-reconciliacao.ts com dezembro de 2026, conferido à mão no livro.
 *
 * Fontes: ledger-entries (todos os movimentos do mês, com o saldo depois de cada um) e receipts (receita e impostos).
 * Nada fica de fora: um tipo de movimento que não se conhece aparece em "outros" com o nome que o Etsy lhe dá.
 */

/** Um movimento guardado: ordem oficial, segundos UTC, tipo, valor e saldo depois dele, em cêntimos. */
export type Move = [seq: number, at: number, type: string, amount: number, balance: number]
export type Category = 'sales' | 'listings' | 'fees' | 'ads' | 'taxes' | 'transfers'

/** Tipos confirmados no livro da loja. O IVA (vat_seller_services) vai para a categoria da taxa a que pertence. */
const CATEGORY: Record<string, Category> = {
  PAYMENT_GROSS: 'sales',
  listing: 'listings', auto_renew_expired: 'listings', renew_sold_auto: 'listings',
  transaction: 'fees', PAYMENT_PROCESSING_FEE: 'fees', vat_on_processing_fees: 'fees',
  prolist: 'ads',
  sales_tax: 'taxes', vat_tax_ep: 'taxes',
  DISBURSE2: 'transfers',
}
const SELLER_VAT = 'vat_seller_services'
/** Taxas que o Etsy faz acompanhar de uma linha vat_seller_services. */
const WITH_VAT = new Set(['listing', 'auto_renew_expired', 'renew_sold_auto', 'transaction', 'prolist'])
const VAT_RATE = 0.23
const VAT_WINDOW = 120

export type Other = { label: string; cents: number; count: number }
/** O mês visto só pelo livro. */
export type Ledger = {
  from: string
  opening: number
  /** movimento imediatamente antes do mês; null se o livro começa neste mês */
  openedAt: string | null
  closing: number
  credits: number
  debits: number
  count: number
  sums: Record<Category, number>
  others: Other[]
}

export const monthStart = (ms: number) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) }
const iso = (s: number) => new Date(s * 1000).toISOString()

/** Junta movimentos por ordem oficial, sem repetidos. */
export function mergeMoves(...lists: Move[][]): Move[] {
  const by = new Map<number, Move>()
  for (const l of lists) for (const m of l) by.set(m[0], m)
  return [...by.values()].sort((a, b) => a[0] - b[0])
}

/** Falta algum movimento? Cada saldo tem de ser o anterior mais o valor. */
export const chained = (moves: Move[]) => moves.every((m, i) => i === 0 || moves[i - 1][4] + m[3] === m[4])

/**
 * Liga cada linha de IVA à sua taxa. O Etsy não dá a referência, mas escreve o IVA logo a seguir (ou, em lote,
 * n taxas e depois n linhas de IVA): serve a taxa livre mais antiga, até 2 min, cujo IVA bate certo ao cêntimo de arredondamento.
 */
export function linkVat(moves: Move[]): Map<number, Move> {
  const links = new Map<number, Move>()
  const used = new Set<number>()
  moves.forEach((vat, i) => {
    if (vat[2] !== SELLER_VAT) return
    const fits = (f: Move) => WITH_VAT.has(f[2]) && !used.has(f[0]) && Math.abs(f[1] - vat[1]) <= VAT_WINDOW && Math.abs(Math.abs(vat[3]) - Math.abs(f[3]) * VAT_RATE) <= 1 && f[3] * vat[3] > 0
    let start = i
    while (start > 0 && vat[1] - moves[start - 1][1] <= VAT_WINDOW) start--
    let end = i
    while (end < moves.length - 1 && moves[end + 1][1] - vat[1] <= VAT_WINDOW) end++
    const fee = moves.slice(start, i).find(fits) ?? moves.slice(i + 1, end + 1).find(fits)
    if (!fee) return
    used.add(fee[0])
    links.set(vat[0], fee)
  })
  return links
}

/** Soma o mês por categoria. `moves` por ordem; pode trazer movimentos anteriores ao mês (o último dá a abertura). */
export function summarize(moves: Move[], from: number): Ledger {
  if (!moves.length) throw new Error('Livro sem movimentos')
  if (!chained(moves)) throw new Error('Faltam movimentos no livro: os saldos não encadeiam')
  const start = from / 1000
  const month = moves.filter((m) => m[1] >= start)
  const before = moves.filter((m) => m[1] < start).at(-1)
  const closing = moves[moves.length - 1][4]
  const opening = before ? before[4] : month[0][4] - month[0][3]
  const sums: Ledger['sums'] = { sales: 0, listings: 0, fees: 0, ads: 0, taxes: 0, transfers: 0 }
  const others = new Map<string, Other>()
  const links = linkVat(moves)
  let [credits, debits] = [0, 0]
  for (const m of month) {
    const [seq, , type, amount] = m
    if (amount > 0) credits += amount
    else debits -= amount
    const cat = CATEGORY[type === SELLER_VAT ? (links.get(seq)?.[2] ?? '') : type]
    if (cat) { sums[cat] += amount; continue }
    const label = type === SELLER_VAT ? 'IVA sem taxa correspondente' : /refund/i.test(type) ? `Reembolso (${type})` : `Outro movimento (${type})`
    const o = others.get(label) ?? { label, cents: 0, count: 0 }
    others.set(label, { label, cents: o.cents + amount, count: o.count + 1 })
  }
  const l: Ledger = { from: new Date(from).toISOString(), opening, openedAt: before ? iso(before[1]) : null, closing, credits, debits, count: month.length, sums, others: [...others.values()].sort((a, b) => a.label.localeCompare(b.label)) }
  if (opening + credits - debits !== closing) throw new Error('A conta do livro não fecha')
  return l
}

export type SaleOrder = { at: string; revenue: number; tax?: number; shipping?: number }
export type Line = { key: string; label: string; cents: number; note?: string }
export type Reconciliation = {
  from: string
  openedAt: string | null
  opening: number
  closing: number
  credits: number
  debits: number
  /** movimentos do mês no livro e encomendas do mês */
  moves: number
  orders: number
  revenue: number
  /** tudo o que está entre a abertura e o saldo final; a soma com a abertura dá o saldo final */
  lines: Line[]
  /** receita − saldo final e onde está; a soma das parcelas dá a diferença */
  gap: number
  parts: Line[]
}

const cents = (v: number | undefined) => Math.round((v ?? 0) * 100)

/** Junta o livro às encomendas. `until` = hora da leitura do livro: uma encomenda posterior ainda não pode lá estar. */
export function reconcile(l: Ledger, orders: SaleOrder[], until: string): Reconciliation {
  const mine = orders.filter((o) => o.at >= l.from && o.at <= until)
  const revenue = mine.reduce((s, o) => s + cents(o.revenue), 0)
  const tax = mine.reduce((s, o) => s + cents(o.tax), 0)
  const shipping = mine.reduce((s, o) => s + cents(o.shipping), 0)
  // pagamentos no livro que não batem com as encomendas: canceladas, viragem do mês, encomenda acabada de entrar
  const rest = l.sums.sales - revenue - tax - shipping
  const lines: Line[] = [
    { key: 'revenue', label: 'Receita', cents: revenue, note: `${mine.length} ${mine.length === 1 ? 'encomenda' : 'encomendas'}, preço menos descontos` },
    ...(shipping ? [{ key: 'shipping', label: 'Portes e embrulho pagos pelos compradores', cents: shipping }] : []),
    { key: 'tax_in', label: 'Impostos pagos pelos compradores', cents: tax },
    { key: 'tax_out', label: 'Impostos que o Etsy retirou', cents: l.sums.taxes },
    { key: 'listings', label: 'Publicar e renovar anúncios', cents: l.sums.listings, note: 'com IVA' },
    { key: 'fees', label: 'Taxas sobre as vendas', cents: l.sums.fees, note: 'com IVA' },
    { key: 'ads', label: 'Etsy Ads', cents: l.sums.ads, note: 'com IVA' },
    { key: 'transfers', label: 'Transferências para o banco', cents: l.sums.transfers },
    ...(rest ? [{ key: 'rest', label: 'Outros: pagamentos que não batem com as encomendas do mês', cents: rest }] : []),
    ...l.others.map((o) => ({ key: `other:${o.label}`, label: `Outros: ${o.label}`, cents: o.cents, note: `${o.count} mov.` })),
  ]
  if (!rest && !l.others.length) lines.push({ key: 'other', label: 'Outros e reembolsos', cents: 0 })
  if (l.opening + lines.reduce((s, x) => s + x.cents, 0) !== l.closing) throw new Error('A reconciliação não fecha')

  // as mesmas linhas vistas do outro lado: o que tirou dinheiro à receita conta a favor da diferença
  const taxes = tax + l.sums.taxes
  const parts: Line[] = [
    ...lines.filter((x) => !['revenue', 'tax_in', 'tax_out'].includes(x.key)).map((x) => ({ ...x, cents: -x.cents || 0 })),
    { key: 'taxes', label: 'Impostos dos compradores', cents: -taxes || 0, note: 'entram e saem' },
    { key: 'opening', label: l.opening < 0 ? 'Saldo negativo na abertura' : 'Saldo que já havia na abertura', cents: -l.opening || 0 },
  ]
  const gap = revenue - l.closing
  if (parts.reduce((s, x) => s + x.cents, 0) !== gap) throw new Error('A diferença não fica explicada')
  return { from: l.from, openedAt: l.openedAt, opening: l.opening, closing: l.closing, credits: l.credits, debits: l.debits, moves: l.count, orders: mine.length, revenue, lines, gap, parts }
}
