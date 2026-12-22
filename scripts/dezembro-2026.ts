import type { Move, SaleOrder } from '../lib/reconciliation'

/**
 * Dezembro de 2026 até 22/12 às 10:27:50 UTC, conferido no livro real: 489 movimentos, de −7,28 € a 28,04 €.
 * Vendas, transferências e Ads têm os valores e as horas reais. Publicações, renovações e o IVA delas têm as quantidades
 * e os valores reais, com horas aproximadas. Sem números de encomenda nem dados de compradores.
 */
const T = (s: string) => Date.parse(`2026-12-${s}Z`) / 1000

/** hora da venda, receita, impostos, sales tax ou IVA, taxa de pagamento, transação, IVA da transação, IVA do pagamento, renovação */
const SALES: [string, number, number, 'sales_tax' | 'vat_tax_ep' | '', number, number, number, number, number][] = [
  ['01T17:34:10', 1000, 0, '', 70, 65, 15, 16, 18],
  ['02T02:05:04', 1000, 0, '', 70, 65, 15, 16, 18],
  ['03T20:14:59', 1500, 0, '', 90, 98, 23, 21, 18],
  ['07T04:28:20', 1000, 80, 'sales_tax', 73, 65, 15, 17, 18],
  ['08T11:19:50', 1300, 107, 'sales_tax', 86, 85, 20, 20, 18],
  ['11T16:37:36', 1100, 0, '', 74, 72, 17, 17, 19],
  ['12T21:06:24', 540, 0, '', 52, 35, 8, 12, 19],
  ['14T09:14:17', 720, 108, 'vat_tax_ep', 63, 47, 11, 14, 19],
  ['15T01:30:26', 540, 0, '', 52, 35, 8, 12, 19],
  ['16T04:50:35', 840, 42, 'sales_tax', 65, 55, 13, 15, 19],
  ['16T07:09:29', 600, 60, 'vat_tax_ep', 56, 39, 9, 13, 19],
  ['17T17:05:24', 660, 45, 'sales_tax', 58, 43, 10, 13, 19],
  ['17T18:06:16', 300, 60, 'vat_tax_ep', 44, 20, 5, 10, 19],
  ['20T04:27:34', 540, 54, 'vat_tax_ep', 54, 35, 8, 12, 19],
  ['20T15:03:06', 600, 41, 'sales_tax', 56, 39, 9, 13, 19],
  ['21T02:23:58', 300, 30, 'vat_tax_ep', 43, 20, 5, 10, 19],
  ['21T15:49:03', 299, 0, '', 42, 19, 4, 10, 19],
]
const ADS: [string, number, number][] = [['10T05:29:56', 17, 4], ['11T05:29:36', 36, 8], ['15T05:29:36', 7, 2], ['17T05:28:27', 4, 1], ['20T05:29:21', 7, 2], ['21T05:29:37', 44, 10], ['22T05:29:24', 40, 9]]
const TRANSFERS: [string, number][] = [['07T11:52:26', 1716], ['14T11:42:29', 826]]

type Raw = [at: number, type: string, amount: number]
const raw: Raw[][] = []
for (const [at, net, tax, kind, pay, fee, feeVat, payVat, renew] of SALES) {
  const t = T(at) + 7
  raw.push([
    [t, 'renew_sold_auto', -renew], [t + 1, 'vat_seller_services', -4], [t + 5, 'PAYMENT_GROSS', net + tax], [t + 5, 'PAYMENT_PROCESSING_FEE', -pay],
    ...(kind ? [[t + 5, kind, -tax] as Raw] : []), [t + 6, 'transaction', -fee], [t + 6, 'vat_seller_services', -feeVat], [t + 8, 'vat_on_processing_fees', -payVat],
  ])
}
for (const [at, v, vat] of ADS) raw.push([[T(at), 'prolist', -v], [T(at), 'vat_seller_services', -vat]])
for (const [at, v] of TRANSFERS) raw.push([[T(at), 'DISBURSE2', -v]])
const spread = (n: number, from: string, to: string, i: number) => Math.round(T(from) + ((T(to) - T(from)) * i) / (n - 1))
for (let i = 0; i < 86; i++) {
  const t = spread(86, '01T03:19:42', '21T21:48:47', i)
  raw.push([[t, 'auto_renew_expired', i < 78 ? -18 : -19], [t + 1, 'vat_seller_services', -4]])
}
// 9/12 às 20:54:30: o Etsy escreveu três taxas seguidas e só depois as três linhas de IVA
raw.push([...Array.from({ length: 3 }, (): Raw => [T('09T20:54:30'), 'listing', -18]), ...Array.from({ length: 3 }, (): Raw => [T('09T20:54:31'), 'vat_seller_services', -4])])
for (let i = 0; i < 83; i++) {
  const t = spread(83, '09T20:54:43', '22T10:27:50', i)
  raw.push([[t, 'listing', i < 8 ? -18 : -19], [t, 'vat_seller_services', -4]])
}

let seq = 46986
let balance = -728
export const OPENING: Move = [seq, Date.parse('2026-11-30T22:42:42Z') / 1000, 'vat_seller_services', -4, balance]
export const MOVES: Move[] = [OPENING, ...raw.sort((a, b) => a[0][0] - b[0][0]).flat().map(([at, type, amount]): Move => [++seq, at, type, amount, (balance += amount)])]
export const ORDERS: SaleOrder[] = SALES.map(([at, net, tax]) => ({ at: `2026-12-${at}.000Z`, revenue: net / 100, ...(tax ? { tax: tax / 100 } : {}) }))
