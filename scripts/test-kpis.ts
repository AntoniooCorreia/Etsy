/** Testes das contas do quadro de KPIs. Sem rede nem base de dados. npm run test:kpis */
import assert from 'node:assert/strict'
import { buildBoard, growth, toOrder, totals, windows, type Order, type Orders, type Receipt } from '../lib/kpis'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('ok', name) }
let id = 0
const o = (at: string, revenue: number, listing_id = 1, qty = 1): Order => ({ id: ++id, at: new Date(at).toISOString(), revenue, items: [{ listing_id, qty }] })
const data = (orders: Order[]): Orders => ({ source: 'etsy', readAt: '2026-12-22T00:20:00Z', from: '2025-12-01T00:00:00Z', orders })
const board = (now: string, orders: Order[]) => buildBoard({ now: new Date(now), data: data(orders), names: new Map([[1, 'Fundo']]), products: [] })

// transações reais de shop.sales (preço de tabela), 9 nov – 20 dez 2026, lidas a 22/12/2026 às 00:25 UTC
const REAL: [string, number][] = [
  ['2026-11-19T19:27:42Z', 11], ['2026-11-21T23:54:18Z', 11], ['2026-11-23T23:00:37Z', 6], ['2026-11-25T18:52:38Z', 6],
  ['2026-12-01T17:34:10Z', 10], ['2026-12-02T02:05:04Z', 10], ['2026-12-03T20:14:59Z', 15], ['2026-12-07T04:28:20Z', 10], ['2026-12-08T11:19:50Z', 13],
  ['2026-12-11T16:37:36Z', 11], ['2026-12-12T21:06:24Z', 9], ['2026-12-14T09:14:17Z', 12], ['2026-12-15T01:30:26Z', 9], ['2026-12-16T04:50:35Z', 14],
  ['2026-12-16T07:09:29Z', 10], ['2026-12-17T17:05:24Z', 11], ['2026-12-17T18:06:16Z', 5], ['2026-12-20T04:27:34Z', 9],
]

t('janelas em UTC: 30 dias contam hoje; mês começa no dia 1', () => {
  const w = windows(new Date('2026-12-22T00:25:00Z'))
  assert.equal(w.last30.from, '2026-11-23T00:00:00.000Z')
  assert.equal(w.thisMonth.from, '2026-12-01T00:00:00.000Z')
  assert.equal(w.prevMonth.from, '2026-11-01T00:00:00.000Z')
  assert.equal(w.prevMonth.to, '2026-12-01T00:00:00.000Z')
  assert.equal(w.prevSame.to, '2026-11-22T00:25:00.001Z')
  assert.equal(w.last30.label, '23 nov – 22 dez')
  assert.equal(w.prevSame.label, '1 nov – 22 nov')
})

t('dados reais: a diferença entre 30 dias e dezembro são as duas vendas de 6 € de novembro', () => {
  const b = board('2026-12-22T00:25:00Z', REAL.map(([at, v]) => o(at, v)))
  assert.deepEqual([b.last30.orders, b.last30.revenue], [16, 160])
  assert.deepEqual([b.thisMonth.orders, b.thisMonth.revenue], [14, 148])
  assert.deepEqual(b.only30.map((x) => x.revenue), [6, 6])
  assert.equal(b.onlyMonth.length, 0)
  assert.equal(b.thisMonth.revenue + b.only30.reduce((s, x) => s + x.revenue, 0) - b.onlyMonth.reduce((s, x) => s + x.revenue, 0), b.last30.revenue)
})

t('dia 31: o dia 1 conta no mês e não nos 30 dias', () => {
  const b = board('2026-12-31T12:00:00Z', [o('2026-12-01T10:00:00Z', 7), o('2026-12-02T00:00:00Z', 5)])
  assert.equal(b.thisMonth.revenue, 12)
  assert.equal(b.last30.revenue, 5)
  assert.equal(b.onlyMonth.length, 1)
})

t('mesmo período: corta à mesma hora; mês anterior mais curto usa-se inteiro; janeiro compara com dezembro', () => {
  const b = board('2026-12-22T10:00:00Z', [o('2026-11-22T09:59:00Z', 1), o('2026-11-22T10:01:00Z', 2), o('2026-11-30T23:59:59Z', 4)])
  assert.equal(b.prevSame.revenue, 1)
  assert.equal(b.prevMonth.revenue, 7)
  const mar = windows(new Date('2027-03-31T12:00:00Z'))
  assert.equal(mar.prevSameCapped, true)
  assert.equal(mar.prevSame.to, '2027-03-01T00:00:00.000Z')
  assert.equal(windows(new Date('2027-01-05T00:00:00Z')).prevMonth.from, '2026-12-01T00:00:00.000Z')
})

t('com a cópia diária, a comparação justa pára onde acabam os dados', () => {
  const orders = REAL.map(([at, v]) => o(at, v))
  const b = buildBoard({ now: new Date('2026-12-22T00:25:00Z'), data: { ...data(orders), source: 'tabela', readAt: '2026-12-20T06:00:33Z' }, names: new Map(), products: [] })
  assert.equal(b.prevSame.window.label, '1 nov – 20 nov')
  assert.equal(b.prevSame.revenue, 11) // só a de 19 nov; a de 21 nov fica de fora
  assert.equal(b.thisMonth.revenue, 148)
})

t('meses: 13, sem buracos, só o atual é parcial, e as fronteiras não contam a dobrar', () => {
  const b = board('2026-12-22T00:25:00Z', [o('2026-11-30T23:59:59Z', 1), o('2026-12-01T00:00:00Z', 2)])
  assert.equal(b.monthly.length, 13)
  assert.equal(b.monthly[0].key, '2025-12')
  assert.deepEqual(b.monthly.filter((m) => m.partial).map((m) => m.key), ['2026-12'])
  assert.deepEqual(b.monthly.slice(-2).map((m) => m.revenue), [1, 2])
})

t('crescimento: sem base é null, nunca +100%', () => {
  assert.equal(growth(5, 0), null)
  assert.equal(growth(0, 0), null)
  assert.equal(growth(15, 10), 50)
  assert.equal(growth(5, 10), -50)
})

const eur = (n: number) => ({ amount: Math.round(n * 100), divisor: 100 })
const receipt = (o: Partial<Receipt> = {}): Receipt => ({
  receipt_id: 9, status: 'Completed', is_paid: true, created_timestamp: Date.parse('2026-12-16T04:50:35Z') / 1000,
  total_price: eur(14), discount_amt: eur(3.5), subtotal: eur(10.5), transactions: [{ listing_id: 5, quantity: 2 }], ...o,
})

t('receita = preço − desconto; bate com o subtotal do Etsy', () => {
  const x = toOrder(receipt())!
  assert.deepEqual([x.revenue, x.discount, x.mismatch, x.items[0].qty], [10.5, 3.5, undefined, 2])
  assert.equal(toOrder(receipt({ discount_amt: eur(0), subtotal: eur(14) }))!.revenue, 14)
  // cêntimos exatos: 14,99 − 20% (3,00) = 11,99
  assert.equal(toOrder(receipt({ total_price: eur(14.99), discount_amt: eur(3), subtotal: eur(11.99) }))!.revenue, 11.99)
  assert.throws(() => toOrder(receipt({ total_price: undefined })))
})

t('se preço − desconto não der o subtotal do Etsy, o quadro assinala', () => {
  const bad = toOrder(receipt({ discount_amt: eur(0) }))!
  assert.equal(bad.mismatch, true)
  assert.equal(toOrder(receipt({ discount_amt: undefined }))!.mismatch, true)
  const b = buildBoard({ now: new Date('2026-12-22T00:25:00Z'), data: data([bad, toOrder(receipt({ receipt_id: 10 }))!]), names: new Map(), products: [] })
  assert.equal(b.mismatches, 1)
})

t('exemplo inventado com descontos: o quadro mostra o cobrado, não o preço de tabela', () => {
  const mk = (id: number, at: string, price: number, off: number) => toOrder(receipt({ receipt_id: id, created_timestamp: Date.parse(at) / 1000, total_price: eur(price), discount_amt: eur(off), subtotal: eur(price - off) }))!
  const b = board('2026-12-22T00:25:00Z', [mk(1, '2026-11-25T18:00:00Z', 6, 1.5), mk(2, '2026-12-03T20:00:00Z', 20, 5), mk(3, '2026-12-14T09:00:00Z', 10, 0)])
  assert.deepEqual([b.thisMonth.revenue, b.thisMonth.discount, b.last30.revenue, b.last30.discount], [25, 5, 29.5, 6.5])
  assert.equal(b.monthly.at(-1)!.revenue, 25)
  assert.deepEqual(b.only30.map((x) => [x.revenue, x.discount]), [[4.5, 1.5]])
})

t('canceladas, reembolsadas por inteiro e por pagar ficam de fora', () => {
  for (const status of ['Canceled', 'canceled', 'Fully Refunded', 'fully refunded']) assert.equal(toOrder(receipt({ status })), null)
  assert.ok(toOrder(receipt({ status: 'Partially Refunded' })))
  assert.equal(toOrder(receipt({ is_paid: false })), null)
})

t('uma encomenda com vários artigos conta 1 encomenda e N artigos', () => {
  const w = windows(new Date('2026-12-22T00:00:00Z')).thisMonth
  const m = totals([{ id: 1, at: '2026-12-05T00:00:00.000Z', revenue: 20, items: [{ listing_id: 1, qty: 2 }, { listing_id: 2, qty: 1 }] }], w)
  assert.deepEqual([m.orders, m.items, m.revenue], [1, 3, 20])
})

t('produtos do motor: ordena por vendas e depois views; sem dados fica null', () => {
  const p = (pid: string, listing_id: number, views: number | null) => ({ id: pid, name: pid, listing_id, published: '2026-12-13T00:00:00Z', views, favorers: views === null ? null : 0, statsAt: null })
  const b = buildBoard({ now: new Date('2026-12-22T00:00:00Z'), data: data([o('2026-12-21T10:00:00Z', 2.99, 12), o('2026-12-21T11:00:00Z', 9, 99)]), names: new Map(), products: [p('a', 10, 39), p('b', 11, null), p('c', 12, 2)] })
  assert.deepEqual(b.products.map((x) => [x.id, x.sales, x.views]), [['c', 1, 2], ['a', 0, 39], ['b', 0, null]])
})

console.log(`${n} testes ok`)
