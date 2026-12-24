/** Mini P&L do separador Custos, com os números de dezembro de 2026 (sem base de dados nem rede). npm run test:pnl */
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { Pnl } from '../app/admin/custos/pnl'
import type { MonthlyPnl } from '../lib/pnl'

const dec: MonthlyPnl = {
  month: '2026-12-01', ledger_read_at: '2026-12-24T16:23:16Z',
  transferred_eur: 25.42, transfers: [{ at: '2026-12-07T11:52:26Z', eur: 17.16 }, { at: '2026-12-14T11:42:29Z', eur: 8.26 }], balance_eur: 24.16,
  costs_eur: 33.19, result_eur: -7.77, to_break_even_eur: 7.77,
  costs: [
    { name: 'Alura Basic', amount: 11.99, currency: 'USD', eur: 11.2, renews_on: '2027-01-24', source: 'Billing', note: null },
    { name: 'Google AI Pro (5 TB)', amount: 21.99, currency: 'EUR', eur: 21.99, renews_on: '2027-01-18', source: 'Fatura', note: null },
  ],
  excluded: [{ name: 'Plano Claude', amount: 20, currency: 'EUR', note: null }],
  etsy_listing_fees_eur: 44.83, listings_published: 95, listings_renewed: 87, listings_renewed_by_sale: 17, etsy_sale_fees_eur: 23.21, etsy_ads_eur: 3.49,
}
const text = (p: Parameters<typeof Pnl>[0]) => renderToStaticMarkup(<Pnl {...p} />).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&')
const has = (t: string, ...xs: string[]) => xs.forEach((x) => assert.ok(t.includes(x), `falta «${x}»`))

const t = text({ pnl: dec })
has(t, 'dezembro de 2026', '25,42 €', '33,19 €', '−7,77 €', 'faltam 7,77 € para o break-even', '24,16 €', '$11.99', '95 publicados')
has(t, 'Fora do P&L por decisão do António: Plano Claude')
assert.ok(!t.includes('20,00 €'), 'o plano do Claude não pode aparecer como gasto')
has(text({ pnl: { ...dec, result_eur: 5, to_break_even_eur: 0 } }), 'break-even atingido')
has(text({ pnl: null }), 'à espera')
has(text({ pnl: null, error: 'x' }), 'Não consegui ler o P&L: x')
console.log('ok P&L')
