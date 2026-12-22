/** Testes de interface do quadro de KPIs: abrir, fechar, teclado e avisos. Sem rede. npm run test:quadro */
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { AGENTS } from '../lib/team-shared'
import { buildBoard, type Orders } from '../lib/kpis'
import type { OfficeData } from '../app/admin/office/types'

const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
const { window } = dom
Object.assign(globalThis, { window, self: window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })

window.HTMLElement.prototype.scrollIntoView = () => {}
window.localStorage.setItem('office-view', '2d')

const board = (o: Partial<Orders> = {}, mismatch = false) =>
  buildBoard({
    now: new Date('2026-12-22T10:00:00Z'),
    data: {
      source: 'etsy', readAt: '2026-12-22T09:55:00Z', from: '2025-12-01T00:00:00Z',
      orders: [
        { id: 1, at: '2026-12-10T10:00:00.000Z', revenue: 7.5, discount: 2.5, mismatch, items: [{ listing_id: 1, qty: 1 }] },
        { id: 2, at: '2026-11-25T10:00:00.000Z', revenue: 6, discount: 0, items: [{ listing_id: 2, qty: 1 }] },
      ],
      ...o,
    },
    names: new Map([[1, 'Fundo de Natal'], [2, 'Fundo Cowboy']]),
    products: [
      { id: 'a', name: 'Color Wheel', listing_id: 12, published: '2026-12-16T00:00:00Z', views: 2, favorers: 0, statsAt: '2026-12-22T06:10:00Z' },
      { id: 'b', name: 'Produto novo', listing_id: 13, published: '2026-12-20T00:00:00Z', views: null, favorers: null, statsAt: null },
    ],
  })

async function main() {
  const { createRoot } = await import('react-dom/client')
  const { KpiBoard } = await import('../app/admin/office/kpi-board')
  const { OfficeScene } = await import('../app/admin/office/scene')
  const root = createRoot(window.document.querySelector('#app') as unknown as Element)
  const all = (s: string) => [...window.document.querySelectorAll(s)] as unknown as HTMLElement[]
  const detail = () => all('#chalk-detail')[0]
  const click = (el: HTMLElement) => act(async () => el.click())
  const named = (s: string, text: RegExp) => all(s).find((e) => text.test(e.textContent!))!
  const draw = (b = board()) => act(async () => root.render(<KpiBoard board={b} />))

  await draw()
  assert.equal(detail().hidden, true)
  // tudo o que abre é um botão nativo: funciona com toque, rato, Enter e Espaço
  const openers = all('.chalk-grid [aria-expanded]')
  assert.equal(openers.length, 5)
  assert.ok(openers.every((e) => e.tagName === 'BUTTON' && e.getAttribute('aria-controls') === 'chalk-detail'))
  const expected = [/deste mês/, /deste mês/, /30 dias e o mês/, /Mês a mês/, /Todos os produtos do motor \(2\)/]
  for (const [i, el] of openers.entries()) {
    await click(el)
    assert.equal(el.getAttribute('aria-expanded'), 'true')
    assert.equal(detail().hidden, false)
    assert.match(detail().textContent!, expected[i])
    assert.equal(window.document.activeElement as unknown, detail())
  }
  console.log('ok cada bloco abre o seu detalhe e leva lá o foco')

  await act(async () => { detail().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event) })
  assert.equal(detail().hidden, true)
  assert.equal(window.document.activeElement as unknown, openers[4])
  await click(openers[2])
  await draw() // a atualização de 20 em 20 s não fecha o detalhe
  assert.equal(detail().hidden, false)
  await click(named('.chalk-close', /Fechar/))
  assert.equal(window.document.activeElement as unknown, openers[2])
  console.log('ok Escape e Fechar devolvem o foco; atualizar não fecha')

  assert.match(openers[2].textContent!, /13,50 €.*já sem 2,50 € de descontos/)
  await click(openers[0])
  assert.match(detail().textContent!, /Fundo de Natal.*2,50 €.*7,50 €/)
  await click(named('.chalk-products td button', /Produto novo/))
  assert.match(detail().textContent!, /Produto novo.*indisponível.*ainda não lido/)
  assert.ok(detail().querySelector('a[href="/admin/etsy/13"]'))
  console.log('ok receita com desconto visível; produto sem leitura diz indisponível')

  assert.equal(all('.chalk-warn').length, 0)
  await draw(board({}, true))
  assert.match(all('.chalk-warn')[0].textContent!, /não dá o subtotal/)
  await draw(board({ source: 'tabela', error: 'x' }))
  assert.match(all('.chalk-warn')[0].textContent!, /preço de tabela/)
  assert.doesNotMatch(all('.chalk-grid')[0].textContent!, /encomendas do Etsy/)
  console.log('ok avisos: conta que não bate e Etsy indisponível')

  const none = { items: [], failed: [] }
  const flags = { muse: true, claude: true, gemini: true }
  const scene: OfficeData = { presence: [], jobs: { muse: none, claude: none, gemini: none }, tokens: flags, enabled: flags, calls: { muse: 0, claude: 0, gemini: 0 }, paused: false, kpis: null, usage: null, now: '2026-12-22T10:00:00Z' }
  assert.equal(AGENTS.length, 3)
  await act(async () => root.render(<><OfficeScene data={scene} /><KpiBoard board={board()} /></>))
  const link = all('a.kpi2d')[0]
  assert.equal(link.getAttribute('href'), '#quadro-kpis')
  assert.equal(all('a.kpi-jump')[0].getAttribute('href'), '#quadro-kpis')
  assert.equal(all('#quadro-kpis').length, 1)
  console.log('ok o quadro na planta do Office leva ao quadro de KPIs')
  await act(async () => root.unmount())
  console.log('5 testes ok')
}
main().catch((e) => { console.error(e); process.exit(1) })
