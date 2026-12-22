/** Testes da reconciliação do Etsy Payments, com dezembro de 2026 já conferido. Sem rede. npm run test:reconciliacao */
import assert from 'node:assert/strict'
import { chained, linkVat, mergeMoves, monthStart, reconcile, summarize, type Move } from '../lib/reconciliation'
import { account } from '../lib/kpis-live'
import { toOrder } from '../lib/kpis'
import { tick, type Deps, type Row, type Values } from '../lib/kpis-worker'
import { MOVES, OPENING, ORDERS } from './dezembro-2026'

let n = 0
const t = async (name: string, fn: () => unknown) => { await fn(); n++; console.log('ok', name) }
const DEC = Date.UTC(2026, 11, 1)
const NOW = '2026-12-22T11:47:45.000Z'
const cents = (r: ReturnType<typeof reconcile>, key: string) => r.lines.find((l) => l.key === key)?.cents
/** Continua o livro com mais movimentos. */
const add = (moves: Move[], ...more: [at: string, type: string, amount: number][]): Move[] => {
  const out = [...moves]
  for (const [at, type, amount] of more) { const l = out[out.length - 1]; out.push([l[0] + 1, Date.parse(at) / 1000, type, amount, l[4] + amount]) }
  return out
}

async function main() {
  const book = summarize(MOVES, DEC)
  const dec = reconcile(book, ORDERS, NOW)

  await t('dezembro: os 489 movimentos dão os totais por tipo lidos no livro', () => {
    const by: Record<string, [number, number]> = {}
    for (const m of MOVES.slice(1)) by[m[2]] = [(by[m[2]]?.[0] ?? 0) + 1, (by[m[2]]?.[1] ?? 0) + m[3]]
    assert.deepEqual(by, {
      auto_renew_expired: [86, -1556], vat_seller_services: [213, -987], renew_sold_auto: [17, -318], PAYMENT_GROSS: [17, 13466], PAYMENT_PROCESSING_FEE: [17, -1048], transaction: [17, -837],
      vat_on_processing_fees: [17, -241], sales_tax: [5, -315], vat_tax_ep: [5, -312], DISBURSE2: [2, -2542], listing: [86, -1623], prolist: [7, -155],
    })
  })

  await t('dezembro fecha ao cêntimo: −7,28 + 134,66 − 99,34 = 28,04', () => {
    assert.deepEqual([dec.opening, dec.credits, dec.debits, dec.closing, dec.moves, dec.orders], [-728, 13466, 9934, 2804, 489, 17])
    assert.equal(dec.openedAt, '2026-11-30T22:42:42.000Z')
    assert.deepEqual(Object.fromEntries(dec.lines.map((l) => [l.key, l.cents])), { revenue: 12839, tax_in: 627, tax_out: -627, listings: -4253, fees: -2321, ads: -191, transfers: -2542, other: 0 })
  })

  await t('dezembro: os 100,35 € entre a receita e o saldo ficam explicados linha a linha', () => {
    assert.equal(dec.gap, 10035)
    assert.deepEqual(Object.fromEntries(dec.parts.map((l) => [l.key, l.cents])), { listings: 4253, fees: 2321, ads: 191, transfers: 2542, other: 0, taxes: 0, opening: 728 })
    assert.equal(dec.parts.reduce((s, l) => s + l.cents, 0), dec.gap)
  })

  await t('IVA: cada linha encontra a sua taxa, também em lote', () => {
    const links = linkVat(MOVES)
    assert.equal(links.size, 213)
    const vat: Record<string, number> = {}
    for (const m of MOVES) { const f = links.get(m[0]); if (f) vat[f[2]] = (vat[f[2]] ?? 0) + m[3] }
    assert.deepEqual(vat, { auto_renew_expired: -344, renew_sold_auto: -68, listing: -344, transaction: -195, prolist: -36 })
  })

  await t('IVA: uma taxa sem IVA (1 cêntimo de Ads) não rouba o IVA da taxa seguinte', () => {
    const m = add([OPENING], ['2026-12-01T05:00:00Z', 'prolist', -1], ['2026-12-01T05:00:10Z', 'listing', -19], ['2026-12-01T05:00:10Z', 'vat_seller_services', -4])
    const l = summarize(m, DEC)
    assert.deepEqual([l.sums.ads, l.sums.listings, l.others], [-1, -23, []])
  })

  await t('tipo desconhecido, reembolso e IVA solto vão para outros, com nome, e a conta continua a fechar', () => {
    const m = add(MOVES, ['2026-12-22T11:00:00Z', 'offsite_ads_fee', -150], ['2026-12-22T11:01:00Z', 'REFUND_GROSS', -300], ['2026-12-22T11:20:00Z', 'vat_seller_services', -99])
    const r = reconcile(summarize(m, DEC), ORDERS, NOW)
    assert.deepEqual(r.lines.filter((l) => l.key.startsWith('other')).map((l) => [l.label, l.cents]), [
      ['Outros: IVA sem taxa correspondente', -99], ['Outros: Outro movimento (offsite_ads_fee)', -150], ['Outros: Reembolso (REFUND_GROSS)', -300],
    ])
    assert.equal(r.closing, 2804 - 549)
    assert.equal(r.opening + r.credits - r.debits, r.closing)
    assert.equal(r.parts.reduce((s, l) => s + l.cents, 0), r.gap)
  })

  await t('pagamento sem encomenda correspondente aparece em outros; encomenda posterior à leitura não entra', () => {
    const r = reconcile(book, ORDERS.slice(1), NOW)
    assert.deepEqual([cents(r, 'revenue'), cents(r, 'rest')], [11839, 1000])
    const later = reconcile(book, [...ORDERS, { at: '2026-12-22T12:00:00.000Z', revenue: 50 }], NOW)
    assert.equal(cents(later, 'revenue'), 12839)
    assert.equal(cents(reconcile(book, [...ORDERS, { at: '2026-11-30T23:59:59.000Z', revenue: 50 }], NOW), 'revenue'), 12839)
  })

  await t('portes pagos pelo comprador têm linha própria', () => {
    const m = add([OPENING], ['2026-12-01T05:00:00Z', 'PAYMENT_GROSS', 1500])
    const r = reconcile(summarize(m, DEC), [{ at: '2026-12-01T04:59:00.000Z', revenue: 10, shipping: 5 }], NOW)
    assert.deepEqual([cents(r, 'revenue'), cents(r, 'shipping'), cents(r, 'rest')], [1000, 500, undefined])
  })

  await t('falta um movimento: recusa em vez de mostrar uma conta errada', () => {
    const hole = MOVES.filter((_, i) => i !== 100)
    assert.equal(chained(MOVES), true)
    assert.equal(chained(hole), false)
    assert.throws(() => summarize(hole, DEC), /não encadeiam/)
    assert.equal(mergeMoves(hole, MOVES.slice(90, 110)).length, MOVES.length)
  })

  await t('viragem do mês: janeiro abre com o saldo final de dezembro; sem movimentos fica igual', () => {
    const jan = Date.UTC(2027, 0, 1)
    const empty = summarize(MOVES, jan)
    assert.deepEqual([empty.opening, empty.closing, empty.count], [2804, 2804, 0])
    const l = summarize(add(MOVES, ['2027-01-01T00:00:00Z', 'listing', -19]), jan)
    assert.deepEqual([l.opening, l.closing, l.count], [2804, 2785, 1])
    assert.equal(monthStart(Date.parse('2026-12-31T23:59:59Z')), DEC)
  })

  await t('encomenda: guarda impostos e portes, e não guarda dados do comprador', () => {
    const eur = (v: number) => ({ amount: v, divisor: 100 })
    const o = toOrder({ receipt_id: 1, status: 'Completed', is_paid: true, created_timestamp: 1, total_price: eur(1000), discount_amt: eur(400), subtotal: eur(600), total_tax_cost: eur(41), total_vat_cost: eur(0), total_shipping_cost: eur(0), transactions: [], name: 'X', buyer_email: 'x@x' } as never)!
    assert.deepEqual([o.revenue, o.tax, o.shipping], [6, 0.41, undefined])
    assert.doesNotMatch(JSON.stringify(o), /name|email|buyer/)
  })

  /** Etsy de mentira com o livro de dezembro: páginas de 100, do mais recente para o mais antigo. */
  const world = (moves: Move[], prevOrders?: unknown) => {
    const row = (key: Row['key']): Row & { value?: unknown } => ({ key, changed_at: null, read_at: null, tried_at: null, next_at: NOW, failures: 0, error: null })
    const rows = { orders: row('orders'), ledger: row('ledger'), lock: row('lock') } as Record<string, Row & { value?: unknown }>
    if (prevOrders) Object.assign(rows.orders, { value: prevOrders, changed_at: NOW, read_at: NOW })
    const w = { now: Date.parse(NOW), moves, calls: [] as string[], fail: false, rows, deps: {} as Deps }
    w.deps = {
      now: () => w.now, meta: async () => Object.values(rows), value: async (k) => (rows[k].value ?? null) as never,
      claim: async () => true, release: async () => {}, save: async (k, p) => { Object.assign(rows[k], p) },
      get: async (path) => {
        w.calls.push(path)
        if (w.fail) throw Object.assign(new Error('x'), { status: 503 })
        const q = new URL(path, 'https://x').searchParams
        const [from, to, off] = [Number(q.get('min_created') ?? 0), Number(q.get('max_created') ?? 9e12), Number(q.get('offset'))]
        const all = path.includes('/receipts')
          ? ORDERS.map((o, i) => ({ receipt_id: i + 1, status: 'Completed', is_paid: true, created_timestamp: Date.parse(o.at) / 1000, total_price: { amount: Math.round(o.revenue * 100), divisor: 100 }, total_tax_cost: { amount: Math.round((o.tax ?? 0) * 100), divisor: 100 }, transactions: [] }))
          : w.moves.filter((m) => m[1] >= from && m[1] <= to).reverse().map((m) => ({ sequence_number: m[0], ledger_id: 5, created_timestamp: m[1], ledger_type: m[2], amount: m[3], balance: m[4], currency: 'EUR', description: 'segredo' }))
        return { count: all.length, results: all.slice(off, off + 100) }
      },
      shopId: async () => 7, quota: () => null, trackedIds: async () => [], weekBase: async () => null,
    }
    const see = () => account(rows.ledger.value as Values['ledger'], rows.orders.value as Values['orders'], rows.ledger.read_at)
    return { w, see }
  }
  const later = (w: { now: number }, min: number) => { w.now += min * 60_000 }

  await t('leitura automática: pagina o mês todo, depois só pede os novos, e o quadro recebe as contas de dezembro', async () => {
    const { w, see } = world(MOVES)
    await tick(w.deps, ['orders', 'ledger'])
    assert.deepEqual(see().reconciliation, dec)
    assert.equal(w.calls.filter((c) => c.includes('ledger')).length, 5)
    assert.doesNotMatch(JSON.stringify(w.rows.ledger.value), /segredo|description|reference/)
    later(w, 5)
    w.calls = []
    w.moves = add(MOVES, ['2026-12-22T11:50:00Z', 'listing', -19], ['2026-12-22T11:50:00Z', 'vat_seller_services', -4])
    await tick(w.deps, ['ledger'])
    assert.equal(w.calls.length, 1)
    assert.deepEqual([see().reconciliation!.closing, cents(see().reconciliation!, 'listings')], [2781, -4276])
  })

  await t('se faltar um movimento já guardado, lê o mês outra vez sozinho', async () => {
    const { w, see } = world(MOVES)
    await tick(w.deps, ['orders', 'ledger'])
    const v = w.rows.ledger.value as { moves: Move[] }
    v.moves = v.moves.filter((_, i) => i !== 50)
    later(w, 5)
    await tick(w.deps, ['ledger'])
    assert.equal(w.rows.ledger.error, null)
    assert.equal(see().reconciliation!.moves, 489)
  })

  await t('falha do Etsy: ficam as contas anteriores, com a hora delas e o erro', async () => {
    const { w, see } = world(MOVES)
    await tick(w.deps, ['orders', 'ledger'])
    const good = w.rows.ledger.read_at
    later(w, 5)
    w.fail = true
    await tick(w.deps, ['ledger'])
    assert.equal(w.rows.ledger.read_at, good)
    assert.match(w.rows.ledger.error!, /erro 503/)
    assert.equal(see().reconciliation!.closing, 2804)
  })

  await t('valores guardados pela versão anterior: não mostra contas até reler, e relê por inteiro', async () => {
    const old = { from: '2025-12-01T00:00:00.000Z', fullAt: NOW, orders: [] }
    assert.deepEqual(account({ cents: 2804, currency: 'EUR', entryAt: NOW }, old, NOW), { reconciliation: null, reconciliationError: null })
    const { w, see } = world(MOVES, old)
    Object.assign(w.rows.ledger, { value: { cents: 2804, currency: 'EUR', entryAt: '2026-12-22T10:27:50.000Z' }, changed_at: NOW, read_at: NOW })
    await tick(w.deps, ['orders', 'ledger'])
    assert.ok(w.calls.some((c) => c.includes('/receipts?min_created=')))
    assert.deepEqual(see().reconciliation, dec)
  })

  console.log(`${n} testes ok`)
}
main().catch((e) => { console.error(e); process.exit(1) })
