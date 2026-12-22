/** Quem não está a trabalhar descansa no lounge, nunca "sem sinal"; quem trabalha continua a trabalhar. Sem rede. npm run test:descanso */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mock } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { AGENTS, STATE_TTL_MIN, shownPresence, type Agent, type Presence, type State } from '../lib/team-shared'
import { bubbleText } from '../app/admin/office/helpers'
import { LOUNGE_WALK, PAUSE_SPOTS, targetFor } from '../app/admin/office/layout-map'
import { isStanding, placeFor, routeBetween, smoothPath, strollStop, type Place } from '../app/admin/office/3d/places'
import { REST_KINDS, REST_LABEL, REST_MS, restOf, restSlot } from '../app/admin/office/rest'
import type { OfficeData } from '../app/admin/office/types'

const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
Object.assign(globalThis, { window, self: window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
window.localStorage.setItem('office-view', '2d')
const T0 = Date.parse('2026-12-22T18:00:00Z')
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 })

const NEVER = /sem.sinal|sem estado|nunca comunicou|não comunicou|sem ligação \(|offline/i
const row = (agent: Agent, state: State, task: string | null, ageMin: number): Presence => ({ agent, state, task, ref_type: null, ref_id: null, updated_at: new Date(T0 - ageMin * 60e3).toISOString() })
const yes = { muse: true, claude: true, gemini: true }
const none = { items: [], failed: [] }
const office = (rows: (Presence | undefined)[], over: Partial<OfficeData> = {}): OfficeData => ({
  presence: AGENTS.map((a, i) => shownPresence(a, rows[i], new Date(T0))), jobs: { muse: none, claude: none, gemini: none },
  tokens: yes, calls: { muse: 0, claude: 0, gemini: 0 }, enabled: yes, paused: false, kpis: null, usage: null, now: new Date(T0).toISOString(), ...over,
})

function logic() {
  const slots = Array.from({ length: 30 }, (_, i) => restSlot(T0) + i)
  for (const a of AGENTS) {
    const idle: (Presence | undefined)[] = [
      undefined,
      row(a, 'parado', null, 1),
      row(a, 'a_trabalhar', null, 1),
      row(a, 'a_rever', '  ', 1),
      ...(['a_trabalhar', 'a_rever', 'em_reuniao', 'parado'] as const).flatMap((s) => [STATE_TTL_MIN + 1, 8 * 60, 30 * 24 * 60].map((min) => row(a, s, 'Tarefa', min))),
    ]
    for (const p of idle) {
      const s = shownPresence(a, p, new Date(T0))
      assert.deepEqual([s.state, s.signal], ['parado', 'descanso'])
      for (const slot of slots) for (const tokens of [yes, { ...yes, [a]: false }]) {
        const text = bubbleText(s, office([], { tokens }), slot)
        assert.doesNotMatch(text, NEVER)
        assert.ok(text.startsWith(REST_LABEL[restOf(a, slot)]) && /descansar/.test(text), text)
        assert.equal(targetFor(a, s.state, restOf(a, slot), slot).room, 'lounge')
        assert.equal(placeFor(a, s.state, restOf(a, slot)).room, 'lounge')
      }
    }
  }
  console.log('ok 1) velho, parado, sem tarefa ou nunca comunicado: a descansar no lounge, nunca "sem sinal"')

  for (const slot of slots) assert.equal(new Set(AGENTS.map((a) => restOf(a, slot))).size, 3)
  for (const a of AGENTS) assert.deepEqual(new Set([0, 1, 2].map((i) => restOf(a, slots[i]))), new Set(REST_KINDS))
  assert.equal(restSlot(T0 + REST_MS) - restSlot(T0), 1)
  console.log('ok 2) os três descansos rodam e nunca há dois agentes no mesmo ao mesmo tempo')

  for (const a of AGENTS) for (const state of ['a_trabalhar', 'a_rever'] as const) for (const age of [0, STATE_TTL_MIN]) for (const slot of slots) {
    const s = shownPresence(a, row(a, state, 'Capa nova', age), new Date(T0))
    assert.deepEqual([s.state, s.task, s.signal], [state, 'Capa nova', 'vivo'])
    assert.match(bubbleText(s, office([]), slot), /^A (trabalhar|rever \/ publicar): Capa nova$/)
    assert.equal(placeFor(a, s.state, restOf(a, slot)).key, `d-${a}`)
    assert.equal(targetFor(a, s.state, restOf(a, slot)).room, a)
  }
  console.log('ok 3) sinal fresco com tarefa: à secretária, com a tarefa, seja qual for o turno')
}

/** Nenhum percurso do descanso atravessa o sofá, a mesa, a bancada ou as plantas do lounge (medidas de 3d/world.ts). */
function paths() {
  const boxes = [['sofá', 8, 6.9, 4.8, 0.95], ['bancada', 11, 2.2, 1.84, 0.64]] as const
  const rounds = [['mesa', 8, 5.2, 0.45], ['planta', 11.4, 7.4, 0.3], ['planta', 4.6, 1.6, 0.25]] as const
  const clear = (from: Place, to: Place) => {
    for (const p of smoothPath(routeBetween(from.stand, from, to)).p) {
      for (const [n, x, z, w, d] of boxes) assert.ok(Math.abs(p.x - x) > w / 2 + 0.15 || Math.abs(p.z - z) > d / 2 + 0.15, `${from.key}→${to.key} passa por ${n} em ${p.x.toFixed(2)},${p.z.toFixed(2)}`)
      for (const [n, x, z, r] of rounds) assert.ok(Math.hypot(p.x - x, p.z - z) > r + 0.15, `${from.key}→${to.key} passa por ${n} em ${p.x.toFixed(2)},${p.z.toFixed(2)}`)
    }
  }
  for (const a of AGENTS) {
    const stops = LOUNGE_WALK.map((_, i) => strollStop(a, i))
    const start = placeFor(a, 'parado', 'passeio')
    const sofa = placeFor(a, 'parado', 'sofa')
    const pause = placeFor(a, 'parado', 'pausa')
    assert.deepEqual([sofa, pause, stops[0]].map(isStanding), [false, true, true])
    stops.forEach((s, i) => {
      const next = stops[(i + 1) % stops.length]
      clear(s, next)
      // quem passeia não encosta a quem faz a pausa
      for (const p of smoothPath([s.stand, next.stand]).p) for (const b of AGENTS) assert.ok(Math.hypot(p.x - PAUSE_SPOTS[b].seat.x, p.z - PAUSE_SPOTS[b].seat.z) > 0.55)
    })
    for (const other of [sofa, pause, placeFor(a, 'a_trabalhar'), placeFor(a, 'em_reuniao')]) for (const s of [start, ...stops, pause, sofa]) {
      if (s.key === other.key) continue
      if (s === start || s === pause || s === sofa) clear(other, s)
      clear(s, other)
    }
    // na troca de turno, quem sai do sofá para passear não passa por cima de quem fica em pausa
    for (const p of smoothPath(routeBetween(sofa.stand, sofa, start)).p) for (const b of AGENTS) assert.ok(Math.hypot(p.x - PAUSE_SPOTS[b].seat.x, p.z - PAUSE_SPOTS[b].seat.z) > 0.55)
  }
  console.log('ok 4) os percursos do descanso não atravessam móveis nem quem está em pausa')
}

async function screen() {
  const { createRoot } = await import('react-dom/client')
  const { OfficeScene } = await import('../app/admin/office/scene')
  const root = createRoot(window.document.querySelector('#app') as unknown as Element)
  const render = (d: OfficeData) => act(async () => root.render(<OfficeScene data={d} />))
  const html = () => window.document.querySelector('#app')!.innerHTML
  const walkers = () => [...window.document.querySelectorAll('.walker')]
  const old = office([row('muse', 'a_trabalhar', 'Checkpoint', 360), undefined, row('gemini', 'parado', null, 200)])
  await render(old)
  const seen = AGENTS.map(() => new Set<string>())
  const spots = AGENTS.map(() => new Set<string>())
  for (let s = 0; s < (3 * REST_MS) / 1000; s++) {
    await act(async () => mock.timers.tick(1000))
    assert.doesNotMatch(html(), NEVER)
    walkers().forEach((w, i) => {
      seen[i].add(/rest-(\w+)/.exec(w.className)![1])
      spots[i].add(w.getAttribute('style')!.replace(/transition.*/, ''))
      assert.match(w.querySelector('.bubble')!.textContent!, /^A descansar/)
      assert.ok(!w.querySelector('.bubble')!.classList.contains('off'))
      assert.equal(w.querySelector('svg')!.style.opacity, '1')
    })
  }
  for (const s of seen) assert.deepEqual(s, new Set(REST_KINDS))
  for (const s of spots) assert.ok(s.size >= 5, 'mexe-se pelo lounge')
  assert.deepEqual([...window.document.querySelectorAll('.legend .chip')].map((c) => c.textContent!.trim()), ['Muse · A descansar', 'Claude · A descansar', 'Gemini · A descansar'])
  console.log('ok 5) ecrã: em 6 min cada agente senta-se, passeia e faz a pausa; nada diz "sem sinal"')

  await render(office([undefined, row('claude', 'a_trabalhar', 'Capa nova', 2), undefined], { now: new Date(Date.now()).toISOString() }))
  assert.equal(walkers()[1].querySelector('.bubble')!.textContent, 'A trabalhar: Capa nova')
  assert.ok(walkers()[1].classList.contains('typing') && !/rest-/.test(walkers()[1].className))
  assert.ok(window.document.querySelector('.desk-claude')!.classList.contains('on'))
  console.log('ok 6) ecrã: com sinal fresco volta à secretária, a escrever, com a tarefa')
  await act(async () => root.unmount())
}

/** O texto não volta a aparecer em nenhum ecrã nem na API. */
function source() {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
  for (const f of [...files('app'), ...files('lib')]) assert.doesNotMatch(readFileSync(f, 'utf8'), /sem[ _]sinal/i, f)
  console.log('ok 7) "sem sinal" não existe em app/ nem lib/')
}

async function main() {
  logic()
  paths()
  source()
  await screen()
  console.log('tudo certo')
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
