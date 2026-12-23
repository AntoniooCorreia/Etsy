/** Testes dos estados em tempo real do Office, sem base de dados nem rede. npm run test:tempo-real */
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { AGENTS, shownPresence, type Presence } from '../lib/team-shared'
import { FULL_MS, LIFE_MS, TICK_MS, teamStream } from '../lib/team-stream'
import type { OfficeData, TeamLive } from '../app/admin/office/types'

const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
Object.assign(globalThis, { window, self: window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
window.localStorage.setItem('office-view', '2d')
const T0 = Date.parse('2026-12-22T13:00:00Z')
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 })
let visible = true
Object.defineProperty(window.document, 'visibilityState', { get: () => (visible ? 'visible' : 'hidden') })

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)) }
const wait = async (ms: number) => { for (let i = 0; i < ms; i += 1000) { mock.timers.tick(1000); await settle() } }

/** Lê o canal como o browser: lista de [evento, dados]. */
function listen(stream: ReadableStream<Uint8Array>) {
  const out = { events: [] as [string, any][], raw: '', closed: false }
  void (async () => {
    const dec = new TextDecoder()
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
      const text = dec.decode(chunk)
      out.raw += text
      const m = /^event: (\w+)\ndata: (.*)\n\n$/.exec(text)
      if (m) out.events.push([m[1], JSON.parse(m[2])])
    }
    out.closed = true
  })()
  return out
}

async function server() {
  let state = 'parado', job = 'A', broken = false, quick = 0, full = 0
  const open = (signal: AbortSignal) => listen(teamStream({
    signal,
    quick: async () => { quick++; if (broken) throw new Error('teste'); return { key: state, states: state } },
    full: async (now, s) => { full++; return { now: now.toISOString(), s, job } },
  }))
  const stop = new AbortController()
  const c = open(stop.signal)
  const names = () => c.events.map((e) => e[0]).join(' ')
  await settle()
  assert.equal(names(), 'estado')
  await wait(TICK_MS * 3)
  assert.equal(names(), 'estado hora hora hora')
  assert.equal(full, 1)
  state = 'a_trabalhar'
  await wait(TICK_MS)
  assert.equal(c.events.at(-1)![0], 'estado')
  assert.equal(c.events.at(-1)![1].s, 'a_trabalhar')
  console.log('ok servidor: envia tudo ao ligar, depois só a hora, e a mudança na leitura seguinte (15 s)')

  job = 'B'
  await wait(FULL_MS)
  assert.equal(c.events.filter((e) => e[0] === 'estado').at(-1)![1].job, 'B')
  console.log('ok servidor: um trabalho novo sem mudança de estado chega em 60 s')

  const errors = mock.method(console, 'error', () => {})
  broken = true
  await wait(TICK_MS * 2)
  assert.deepEqual(c.events.slice(-2).map((e) => e[0]), ['falha', 'falha'])
  broken = false
  await wait(TICK_MS)
  assert.notEqual(c.events.at(-1)![0], 'falha')
  assert.equal(c.closed, false)
  broken = true
  await wait(TICK_MS * 5)
  assert.equal(c.closed, true)
  assert.match(c.raw, /retry: 15000/)
  errors.mock.restore()
  broken = false
  console.log('ok servidor: uma falha avisa e recupera; cinco seguidas fecham e pedem espera de 15 s')

  const stop2 = new AbortController()
  const gone = open(stop2.signal)
  await wait(TICK_MS * 2)
  stop2.abort()
  await settle()
  const reads = quick
  await wait(TICK_MS * 5)
  assert.equal(quick, reads)
  console.log('ok servidor: quando o browser sai, pára de ler a base de dados', gone.events.length > 0)

  const long = open(new AbortController().signal)
  await wait(LIFE_MS + 1000)
  assert.equal(long.closed, true)
  const after = quick
  await wait(3000)
  assert.equal(quick, after)
  console.log('ok servidor: a ligação fecha aos 4 min, para confirmar a sessão de novo')
}

class FakeSource {
  static CLOSED = 2
  static all: FakeSource[] = []
  static get last() { return FakeSource.all.at(-1)! }
  static get open() { return FakeSource.all.filter((s) => s.readyState !== 2).length }
  readyState = 1
  onerror: (() => void) | null = null
  on = new Map<string, (e: { data: string }) => void>()
  constructor(public url: string) { FakeSource.all.push(this) }
  addEventListener(n: string, f: (e: { data: string }) => void) { this.on.set(n, f) }
  close() { this.readyState = 2 }
  send(n: string, data: unknown) { return act(async () => this.on.get(n)!({ data: JSON.stringify(data) })) }
  fail(state: number) { this.readyState = state; return act(async () => this.onerror!()) }
}

async function browser() {
  Object.assign(globalThis, { EventSource: FakeSource })
  const { createRoot } = await import('react-dom/client')
  const { OfficeScene } = await import('../app/admin/office/scene')
  const team = (task: string | null): TeamLive => {
    const now = new Date()
    const row: Presence = { agent: 'gemini', state: task ? 'a_trabalhar' : 'parado', task, ref_type: null, ref_id: null, updated_at: now.toISOString() }
    const none = { items: [], failed: [] }
    return {
      presence: AGENTS.map((a) => shownPresence(a, a === 'gemini' ? row : undefined, now)), jobs: { muse: none, claude: none, gemini: none },
      tokens: { muse: true, claude: true, gemini: true }, calls: { muse: 0, claude: 0, gemini: 0 }, enabled: { muse: true, claude: true, gemini: true }, paused: false, now: now.toISOString(),
    }
  }
  const page = (task: string | null): OfficeData => ({ ...team(task), kpis: null, usage: null })
  const root = createRoot(window.document.querySelector('#app') as unknown as Element)
  const render = (d: OfficeData) => act(async () => root.render(<OfficeScene data={d} />))
  const gemini = () => window.document.querySelectorAll('.walker .bubble')[AGENTS.indexOf('gemini')].textContent!
  const pill = () => window.document.querySelector('.live-pill')!.textContent!.trim()
  const tick = (ms: number) => act(async () => mock.timers.tick(ms))
  const show = (v: boolean) => { visible = v; return act(async () => void window.document.dispatchEvent(new window.Event('visibilitychange'))) }

  const old = page(null)
  await render(old)
  assert.equal(FakeSource.last.url, '/api/admin/office/estados')
  assert.equal(pill(), 'A ligar…')
  await tick(1000)
  await FakeSource.last.send('estado', team('Capa nova'))
  assert.equal(gemini(), 'A trabalhar: Capa nova')
  assert.match(pill(), /^Ao vivo · \d\d:\d\d:\d\d$/)
  console.log('ok browser: o estado do Gemini muda sem recarregar a página')

  await render({ ...old })
  assert.equal(gemini(), 'A trabalhar: Capa nova')
  await tick(1000)
  await render(page('Mais recente'))
  assert.equal(gemini(), 'A trabalhar: Mais recente')
  console.log('ok browser: uma página mais antiga não desfaz o tempo real, uma mais recente ganha')

  await FakeSource.last.send('falha', {})
  assert.equal(pill(), 'Sem ligação ao vivo')
  assert.equal(gemini(), 'A trabalhar: Mais recente')
  await FakeSource.last.send('hora', { now: new Date().toISOString() })
  assert.match(pill(), /^Ao vivo/)
  const n = FakeSource.all.length
  await FakeSource.last.fail(0)
  assert.equal(pill(), 'A ligar…')
  assert.equal(FakeSource.all.length, n)
  await FakeSource.last.fail(2)
  assert.equal(pill(), 'Sem ligação ao vivo')
  await tick(15000)
  assert.equal(FakeSource.all.length, n + 1)
  await FakeSource.last.fail(2)
  await tick(29000)
  assert.equal(FakeSource.all.length, n + 1)
  await tick(1000)
  assert.equal(FakeSource.all.length, n + 2)
  console.log('ok browser: numa falha guarda o último estado e volta a tentar, cada vez mais devagar')

  await show(false)
  assert.equal(FakeSource.open, 0)
  await show(true)
  assert.equal(FakeSource.open, 1)
  await tick(4 * 60_000)
  await act(async () => void window.dispatchEvent(new window.Event('pointermove')))
  await tick(4 * 60_000)
  assert.equal(FakeSource.open, 1)
  await tick(60_000)
  assert.equal(FakeSource.open, 0)
  assert.equal(pill(), 'Em espera')
  await act(async () => void window.dispatchEvent(new window.Event('pointermove')))
  assert.equal(FakeSource.open, 1)
  await act(async () => root.unmount())
  assert.equal(FakeSource.open, 0)
  console.log('ok browser: fecha com o separador escondido e após 5 min parado; uma só ligação de cada vez')
}

server().then(browser).then(() => { console.log('tudo certo'); process.exit(0) }, (e) => { console.error(e); process.exit(1) })
