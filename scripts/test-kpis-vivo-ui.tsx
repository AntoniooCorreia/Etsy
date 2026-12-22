/** Testes do quadro ao vivo no browser: cadência, separador escondido, falhas, sessão e avisos. Sem rede. npm run test:kpis-vivo-ui */
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { buildBoard } from '../lib/kpis'
import { SOURCE_KEYS, SOURCES, type Live } from '../lib/kpis-live-shared'

const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office', pretendToBeVisual: false })
Object.assign(globalThis, { window, self: window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const T0 = Date.parse('2026-12-22T11:00:00Z')
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 })

let visible = true
Object.defineProperty(window.document, 'visibilityState', { get: () => (visible ? 'visible' : 'hidden') })

const live = (o: Partial<Live> = {}): Live => ({
  v: 'a', now: new Date(Date.now()).toISOString(), today: { orders: 1, items: 1, revenue: 9, discount: 0, label: '2026-12-22' },
  board: buildBoard({ now: new Date(T0), data: { source: 'etsy', readAt: new Date(T0).toISOString(), from: '2025-12-01T00:00:00Z', orders: [{ id: 1, at: '2026-12-22T09:00:00.000Z', revenue: 9, items: [{ listing_id: 11, qty: 1 }] }] }, names: new Map([[11, 'Fundo de Natal']]), products: [] }),
  shop: { favorers: 512, sold: 4463, active: 991 }, traffic: { views: 190768, favorers: 7907, active: 991, week: { since: '2026-12-15', views: 214, favorers: -3 } },
  balance: { cents: 12345, currency: 'EUR', entryAt: '2026-12-22T10:12:00Z' }, winners: [], salesCopyAt: '2026-12-22T06:27:39Z', quota: { limit: 10000, remaining: 9100 },
  sources: SOURCE_KEYS.map((key) => ({ key, readAt: new Date(Date.now()).toISOString(), nextAt: new Date(Date.now() + 30_000).toISOString(), error: null, every: SOURCES[key].every })), ...o,
})

async function main() {
  let answer: () => { status: number; body: unknown } = () => ({ status: 200, body: { ...live(), same: true } })
  const calls: string[] = []
  globalThis.fetch = (async (u: string) => {
    calls.push(String(u))
    const { status, body } = answer()
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)) })
  const wait = async (s: number) => { for (let i = 0; i < s; i++) { await act(async () => mock.timers.tick(1000)); await flush() } }
  const show = async (v: boolean) => { visible = v; await act(async () => void window.document.dispatchEvent(new window.Event('visibilitychange'))); await flush() }
  const text = () => window.document.body.textContent!
  const status = () => window.document.querySelector('.live-status summary')!.textContent!

  const { createRoot } = await import('react-dom/client')
  const { KpiLive } = await import('../app/admin/office/kpi-live')
  const root = createRoot(window.document.querySelector('#app') as unknown as Element)
  await act(async () => root.render(<KpiLive initial={live()} />))
  await flush()

  assert.equal(calls.length, 1)
  await wait(20)
  assert.equal(calls.length, 5)
  await wait(3)
  assert.match(status(), /Atualizado há 3 s/)
  console.log('ok pergunta de 5 em 5 s e conta os segundos')

  assert.match(text(), /Visitasindisponível/)
  assert.match(text(), /Conversãoindisponível/)
  assert.match(text(), /190 768/)
  assert.match(text(), /\+214 desde o registo de 15 dez/)
  assert.match(text(), /−3 desde/)
  assert.match(text(), /Ainda ninguém apontou vencedores/)
  console.log('ok visitas e conversão indisponíveis, nunca zero; sem vencedores inventados')

  const bank = () => window.document.querySelector('.live-bank')!.textContent!
  assert.match(bank(), /Disponível para transferirindisponível.*Pendente, ainda não disponívelindisponível.*Próxima transferênciaindisponível/)
  assert.match(bank(), /Saldo total no Etsy Payments123,45 €Derivado: .*22\/12, 10:12.*não é o valor disponível.*ledger-entries.*lido há/)
  assert.equal(window.document.querySelectorAll('.live-bank :is(button, a, form, input)').length, 0)
  console.log('ok saldo: total com fonte e hora; disponível, pendente e próxima transferência indisponíveis; nenhuma ação')

  const more = live({ v: 'b', balance: null, today: { orders: 2, items: 2, revenue: 18, discount: 0, label: '' }, winners: [{ listing_id: 11, name: 'Fundo de Natal', active: true, views: 44, views7: null, favorers: 4, sales30: 3, orders30: 2, salesAll: 6, statsAt: new Date().toISOString(), by: 'muse', markedAt: '2026-12-22T09:00:00Z', note: 'vende todos os anos' }] })
  answer = () => ({ status: 200, body: more })
  await wait(5)
  assert.match(text(), /Encomendas hoje2/)
  assert.match(bank(), /Saldo total no Etsy Paymentsindisponível/)
  const row = window.document.querySelector('.winners tbody tr')!.textContent!
  assert.match(row, /Fundo de Natal.*Apontado por Muse a 22 dez: vende todos os anos.*3 \(2 enc\.\)6 *44indisponível4/)
  answer = () => ({ status: 200, body: { same: true, v: 'b', now: new Date().toISOString(), sources: live().sources, quota: null } })
  await wait(5)
  assert.match(calls.at(-1)!, /v=b/)
  assert.match(text(), /Encomendas hoje2/)
  console.log('ok número novo aparece sozinho; "nada mudou" mantém o quadro')

  await show(false)
  const before = calls.length
  await wait(120)
  assert.equal(calls.length, before)
  await show(true)
  assert.equal(calls.length, before + 1)
  console.log('ok separador escondido: zero pedidos; ao voltar pergunta logo')

  answer = () => ({ status: 500, body: {} })
  const at = calls.length
  await wait(5)
  assert.equal(calls.length, at + 1)
  assert.match(status(), /Sem ligação ao painel.*Última resposta há/)
  await wait(9)
  assert.equal(calls.length, at + 1)
  await wait(1)
  assert.equal(calls.length, at + 2)
  await wait(300)
  assert.ok(calls.length <= at + 9, `${calls.length - at} pedidos em 5 min de falha`)
  assert.match(text(), /Encomendas hoje2/) // os números ficam, com o aviso
  answer = () => ({ status: 200, body: { same: true, v: 'b', now: new Date().toISOString(), sources: live().sources, quota: null } })
  await wait(60)
  assert.match(status(), /Atualizado há/)
  console.log('ok falha: avisa, mantém os números, espera cada vez mais e recupera')

  const old = live().sources.map((s) => (s.key === 'orders' ? { ...s, readAt: new Date(Date.now() - 600_000).toISOString() } : s.key === 'ledger' ? { ...s, error: 'o Etsy recusou o acesso (403)' } : s.key === 'shop' ? { ...s, error: 'o Etsy pediu para abrandar (limite de pedidos)', nextAt: new Date(Date.now() + 600_000).toISOString() } : s))
  answer = () => ({ status: 200, body: { same: true, v: 'b', now: new Date().toISOString(), sources: old, quota: null } })
  await wait(5)
  assert.match(text(), /desatualizado: lido há 10 min/)
  assert.match(text(), /erro: o Etsy pediu para abrandar.*Nova tentativa daqui a 10 min/)
  assert.match(bank(), /erro: o Etsy recusou o acesso \(403\)\. Valor de há/)
  console.log('ok fonte atrasada diz desatualizado; fonte com erro diz porquê e quando volta a tentar')

  answer = () => ({ status: 401, body: {} })
  await wait(5)
  const end = calls.length
  await wait(120)
  await show(false)
  await show(true)
  assert.equal(calls.length, end)
  assert.match(status(), /A sessão terminou/)
  console.log('ok sessão terminada: pára de perguntar e avisa')

  await act(async () => root.unmount())
  console.log('8 testes ok')
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
