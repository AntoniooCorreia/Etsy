/**
 * Testes do painel no telemóvel: menu do topo, etiquetas dos cartões e gráficos (sem base de dados nem rede).
 * npm run test:telemovel
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin' })
const { window } = dom
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })

const ok = (name: string, value: unknown) => {
  assert.ok(value, name)
  console.log('ok', name)
}

async function main() {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { PathnameContext } = await import('next/dist/shared/lib/hooks-client-context.shared-runtime')
  const { Sidebar } = await import('../app/admin/sidebar')
  const { Bars } = await import('../app/admin/charts')

  /* ---------- menu ---------- */
  const root = createRoot(document.getElementById('app')!)
  const show = (path: string) =>
    act(async () => root.render(
      <PathnameContext.Provider value={path}>
        <Sidebar brand={<b>AL</b>}><a href="#x">Office</a><span>email</span></Sidebar>
      </PathnameContext.Provider>,
    ))
  const button = () => document.getElementById('menu-toggle')!
  const open = () => button().getAttribute('aria-expanded') === 'true' && !!document.querySelector('.sidebar.open')
  const click = (el: Element) => act(async () => void el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))

  await show('/admin')
  ok('o menu começa fechado e o botão aponta para ele', !open() && document.getElementById(button().getAttribute('aria-controls')!))
  await click(button())
  ok('tocar em Menu abre', open() && button().textContent === 'Fechar')
  await click(document.querySelector('.menu span')!)
  ok('tocar fora de um link não fecha', open())
  await click(document.querySelector('.menu a')!)
  ok('tocar num link fecha', !open())
  await click(button())
  await show('/admin/office')
  ok('mudar de página fecha', !open())
  await click(button())
  await act(async () => void document.querySelector('.menu a')!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  ok('Escape fecha e devolve o foco ao botão', !open() && document.activeElement === button())

  /* ---------- gráficos ---------- */
  const labels = async (n: number, every?: number) => {
    await act(async () => root.render(<Bars data={Array.from({ length: n }, (_, i) => ({ label: `d${i}`, value: i }))} every={every} />))
    return [...document.querySelectorAll('.bars-axis span')].map((s) => s.textContent).filter(Boolean)
  }
  assert.deepEqual(await labels(13), ['d0', 'd3', 'd6', 'd9', 'd12'])
  assert.deepEqual(await labels(17, 15), ['d0', 'd16'])
  assert.deepEqual(await labels(1), ['d0'])
  ok('o eixo não junta dois rótulos no fim', true)
  ok('as barras aceitam toque sem entrarem na ordem do Tab', [...document.querySelectorAll('.bar')].every((b) => b.getAttribute('tabindex') === '-1'))

  /* ---------- tabelas que viram cartões: sem etiqueta, um número no telemóvel não se percebe ---------- */
  for (const file of ['app/admin/page.tsx', 'app/admin/programacao/page.tsx']) {
    const src = readFileSync(file, 'utf8')
    assert.equal(src.match(/className="table"/g), null, `${file}: tabela que não vira cartão`)
    const cells = src.match(/<td\b[^>]*>/g) ?? []
    const bare = cells.filter((c) => !/data-label=|\bfull\b|\bthumb\b|\bpos\b/.test(c))
    assert.deepEqual(bare, [], `${file}: células sem etiqueta`)
    ok(`${file}: ${cells.length} células com etiqueta ou título`, cells.length > 0)
  }
}

main().then(() => process.exit(0), (e) => {
  console.error(e)
  process.exit(1)
})
