/**
 * Testes dos trabalhos em bullets no Office (sem base de dados nem rede).
 * npm run test:trabalhos
 */
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { NextRequest } from 'next/server'
import { AGENTS, QUEUE_TASK, openCalls, shownPresence, type Agent, type Presence, type PresenceEvent, type TeamMessage } from '../lib/team-shared'
import { MAX_RECENT, buildJobs, type AgentJobs, type QueueItem } from '../app/admin/office/jobs'
import type { OfficeData } from '../app/admin/office/types'

const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
const { window } = dom
Object.assign(globalThis, { window, self: window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
window.localStorage.setItem('office-view', '2d')

let n = 0
let chain: Promise<void> = Promise.resolve()
const t = (name: string, fn: () => void | Promise<void>) => {
  chain = chain.then(async () => {
    await fn()
    n++
    console.log('ok', name)
  })
}

const NOW = new Date('2026-12-22T10:00:00Z')
const at = (hhmm: string) => `2026-12-22T${hhmm}:00.000Z`
let evId = 0
const ev = (hhmm: string, state: PresenceEvent['state'], task: string | null, agent: Agent = 'claude'): PresenceEvent => ({ id: ++evId, agent, state, task, at: at(hhmm), set_by: null })
const row = (agent: Agent, state: Presence['state'], task: string | null): Presence => ({ agent, state, task, ref_type: null, ref_id: null, updated_at: at('09:30') })
const call = (body: string): TeamMessage => ({
  id: 'c1', channel: 'geral', author: 'antonio', kind: 'pergunta', body, mentions: ['claude'], ref_type: null, ref_id: null, details: null,
  trigger: 'humano', sync_slot: null, meeting: null, reply_to: null, depth: 0, client_id: null, created_at: at('09:40'),
})
const jobsOf = (p: Presence | undefined, events: PresenceEvent[], calls: TeamMessage[] = [], agent: Agent = 'claude') =>
  buildJobs({ shown: shownPresence(agent, p, NOW), presence: p, events, calls, now: NOW })
const task = (o: Partial<QueueItem>): QueueItem => ({
  id: 'q1', key: 'texto-loja', type: 'texto', title: 'Texto da loja', state: 'needs_review', label: 'À espera do Muse', reason: null, added_by: 'claude',
  approval_ref: 'registo 1', created_at: at('08:00'), finished_at: null, reviewed_at: null, ...o,
})
const queueJobs = (queue: QueueItem[], p?: Presence) =>
  buildJobs({ shown: shownPresence('gemini', p, NOW), presence: p, events: [], calls: [], queue, now: NOW })
const value = (j: { rows: { label: string; value: string }[] }, label: string) => j.rows.find((r) => r.label === label)?.value

/* ---------- arrumar os trabalhos ---------- */

t('tarefa em curso primeiro, com início; as anteriores com início e fim', () => {
  // a base de dados devolve da mais recente para a mais antiga
  const jobs = jobsOf(row('claude', 'a_rever', 'B'), [ev('08:00', 'a_trabalhar', 'A'), ev('09:00', 'a_trabalhar', 'B'), ev('09:30', 'a_rever', 'B')].reverse())
  assert.deepEqual(jobs.map((j) => [j.section, j.title]), [['a_fazer', 'B'], ['feito', 'A']])
  assert.match(value(jobs[0], 'Quando')!, /09:00 até agora/)
  assert.match(value(jobs[1], 'Quando')!, /08:00 até .*09:00/)
})

t('tarefa retomada aparece uma vez, com os dois períodos', () => {
  const jobs = jobsOf(row('claude', 'a_trabalhar', 'A'), [ev('07:00', 'a_trabalhar', 'A'), ev('08:00', 'a_trabalhar', 'B'), ev('09:00', 'a_trabalhar', 'A')])
  assert.deepEqual(jobs.map((j) => j.title), ['A', 'B'])
  assert.equal(value(jobs[0], 'Períodos')!.split('\n').length, 2)
})

t('sem fim registado não se inventa um fim, e uma marcação expirada não aparece como atual', () => {
  const p: Presence = { ...row('gemini', 'a_trabalhar', 'X'), origin: 'antigravity', set_by: 'muse', expires_at: at('09:50') }
  const [j] = jobsOf(p, [ev('08:00', 'a_trabalhar', 'X', 'gemini')], [], 'gemini')
  assert.equal(j.section, 'por_fazer')
  assert.match(j.summary, /Falta confirmar/)
  assert.match(value(j, 'Quando')!, /sem fim registado/)
})

t('parado, tarefas de segundos e fila automática não contam como trabalhos do histórico', () => {
  assert.deepEqual(jobsOf(row('claude', 'parado', null), [ev('08:00', 'parado', null), ev('08:10', 'a_trabalhar', 'A responder à chamada'), ev('08:20', 'a_trabalhar', `${QUEUE_TASK}Capa`)]), [])
})

t('histórico limitado; chamadas e fila do Gemini com o seu detalhe', () => {
  const many = Array.from({ length: 20 }, (_, i) => ev(`0${Math.floor(i / 10)}:${10 + (i % 10)}`, 'a_trabalhar', `T${i}`))
  assert.equal(jobsOf(undefined, many).filter((j) => j.section === 'feito').length, MAX_RECENT)
  const [c] = jobsOf(undefined, [], [call('@claude vê isto')])
  assert.deepEqual([c.section, c.title, c.text], ['por_fazer', 'Responder a António', '@claude vê isto'])
  assert.match(c.summary, /Geral.*vê isto/)
  const [q] = queueJobs([task({})])
  assert.deepEqual([q.section, q.href, value(q, 'Registo'), value(q, 'Estado')], ['por_fazer', '/admin/office/gemini?t=q1', 'registo 1', 'À espera do Muse'])
})

t('cada estado da fila cai na secção certa, sempre com resumo', () => {
  const states = ['running', 'queued', 'needs_review', 'failed', 'blocked', 'done', 'rejected'] as const
  const jobs = queueJobs(states.map((state) => task({ id: state, state, reason: 'motivo' })))
  assert.deepEqual(Object.fromEntries(jobs.map((j) => [j.id.slice(5), j.section])), {
    running: 'a_fazer', queued: 'por_fazer', needs_review: 'por_fazer', failed: 'por_fazer', blocked: 'por_fazer', done: 'feito', rejected: 'feito',
  })
  for (const j of jobs) assert.match(j.summary, /^Texto pedido por Claude\. .+\.$/)
})

t('a tarefa que corre na fila aparece uma só vez', () => {
  const jobs = queueJobs([task({ state: 'running' })], row('gemini', 'a_trabalhar', `${QUEUE_TASK}Texto da loja`))
  assert.deepEqual(jobs.map((j) => j.title), ['Texto da loja'])
})

t('ensaios não aparecem, seja qual for o estado; trabalho com nomes parecidos fica', () => {
  const real = 'Primeira tarefa real: resposta curta de boas-vindas'
  assert.deepEqual(queueJobs([
    task({ key: 'primeira-real-2026-12-22', title: real, state: 'queued' }), task({ id: 'q2', title: real, state: 'done' }),
    task({ id: 'q3', key: 'teste-capa' }), task({ id: 'q4', title: 'Teste: capa' }),
  ], row('gemini', 'a_trabalhar', `${QUEUE_TASK}${real}`)), [])
  assert.deepEqual(jobsOf(undefined, [ev('08:00', 'a_trabalhar', real), ev('09:00', 'parado', null)]), [])
  const kept = ['Testar token novo do Claude na Sala', 'Teste de cores para a capa', 'Primeira tarefa do dia']
  assert.equal(queueJobs(kept.map((title, i) => task({ id: `k${i}`, key: `testemunhos-${i}`, title }))).length, 3)
})

t('chamadas antigas e pedidos de presença não aparecem; um pedido real recente fica', () => {
  const old = { ...call('@claude vê isto'), created_at: '2026-12-21T09:59:00.000Z' }
  assert.deepEqual(jobsOf(undefined, [], [old, call('@claude marca presença na Sala.')]), [])
  assert.equal(jobsOf(undefined, [], [call('@claude melhora a presença da loja no Pinterest')]).length, 1)
})

t('repetir o pedido de presença atende o anterior; uma pergunta anterior continua por atender', () => {
  const c = (id: string, hhmm: string, body: string) => ({ ...call(body), id, created_at: at(hhmm) })
  const failed = c('a', '08:00', '@gemini marca presença na Sala.')
  const question = c('b', '08:10', '@gemini qual é o plano?')
  const answered = c('c', '08:20', '@gemini marca presença na Sala.')
  assert.deepEqual(openCalls([failed, question, answered], new Set(['c'])).map((m) => m.id), ['b'])
  assert.deepEqual(openCalls([failed], new Set()).map((m) => m.id), ['a'])
})

/* ---------- interface ---------- */

const none: AgentJobs = { items: [], failed: [] }
const EVIL = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'
const data = (jobs: Partial<Record<Agent, AgentJobs>>): OfficeData => ({
  presence: AGENTS.map((a) => shownPresence(a, row(a, 'a_trabalhar', `Tarefa do ${a}`), NOW)),
  jobs: { muse: none, claude: none, gemini: none, ...jobs },
  tokens: { muse: true, claude: true, gemini: true },
  calls: { muse: 0, claude: 0, gemini: 0 },
  enabled: { muse: true, claude: true, gemini: true },
  paused: false, kpis: null, usage: null, now: NOW.toISOString(),
})
const $ = <T extends Element = HTMLElement>(s: string) => window.document.querySelector(s) as unknown as T | null
const panel = () => $('.jobs-panel')

t('clicar na frase abre os bullets da pessoa certa; alternar, trocar e fechar', async () => {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { OfficeScene } = await import('../app/admin/office/scene')
  const root = createRoot($('#app')!)
  const jobs = {
    claude: { items: jobsOf(row('claude', 'a_trabalhar', 'Tarefa do claude'), [ev('08:00', 'a_trabalhar', 'Antiga'), ev('09:00', 'a_trabalhar', 'Tarefa do claude')], [call(EVIL)]), failed: [] },
    gemini: { items: [], failed: ['o histórico'] },
  }
  const render = (d: OfficeData) => act(async () => root.render(<OfficeScene data={d} />))
  const click = (el: Element | null) => act(async () => (el as HTMLElement).click())
  const person = (a: Agent) => window.document.querySelectorAll('.walker')[AGENTS.indexOf(a)] as unknown as HTMLButtonElement
  await render(data(jobs))
  assert.equal(panel(), null)
  assert.equal(person('claude').tagName, 'BUTTON')
  assert.equal(person('claude').getAttribute('aria-expanded'), 'false')

  await click(person('claude').querySelector('.bubble'))
  assert.match(panel()!.querySelector('h2')!.textContent!, /Claude/)
  assert.deepEqual([...panel()!.querySelectorAll('.job-title')].map((e) => e.textContent), ['Tarefa do claude', 'Responder a António', 'Antiga'])
  assert.ok([...panel()!.querySelectorAll('.job-summary')].every((e) => e.textContent!.length > 15))
  assert.equal(panel()!.querySelectorAll('.job-summary').length, 3)

  // só as três secções; "Já feito" começa minimizado, abre e volta a fechar
  assert.deepEqual([...panel()!.querySelectorAll('h3')].map((e) => e.textContent), ['A fazer', 'Por fazer', 'Já feito'])
  const doneBox = () => panel()!.querySelector('details.jobs-section') as unknown as HTMLDetailsElement
  assert.match(doneBox().textContent!, /^Já feito.*Antiga/)
  assert.equal(doneBox().open, false)
  await click(doneBox().querySelector('summary'))
  assert.equal(doneBox().open, true)
  await click(doneBox().querySelector('summary'))
  assert.equal(doneBox().open, false)
  await click(doneBox().querySelector('summary'))
  assert.equal(person('claude').getAttribute('aria-expanded'), 'true')
  assert.equal(person('claude').getAttribute('aria-controls'), panel()!.id)
  assert.equal(window.document.activeElement as unknown, panel())

  // cada bullet tem o seu detalhe, fechado até se clicar
  const items = [...panel()!.querySelectorAll('.job details')] as unknown as HTMLDetailsElement[]
  assert.equal(items.length, 3)
  for (const d of items) {
    assert.equal(d.open, false)
    assert.ok(d.querySelector('.job-detail')!.textContent!.length > 5)
  }
  await click(items[2].querySelector('summary'))
  assert.deepEqual(items.map((d) => d.open), [false, false, true])
  assert.match(items[2].textContent!, /08:00 até/)

  // texto malicioso fica como texto
  assert.equal(items[1].querySelector('.job-text')!.textContent, EVIL)
  assert.equal(panel()!.querySelector('img, script'), null)
  assert.equal((window as unknown as { __xss?: number }).__xss, undefined)

  // a atualização de 20 em 20 s não fecha o que está aberto
  await render(data({ ...jobs }))
  assert.equal((panel()!.querySelectorAll('.job details')[2] as unknown as HTMLDetailsElement).open, true)
  assert.equal(doneBox().open, true)

  // outra pessoa: vazio e erro
  await click(person('muse'))
  assert.match(panel()!.textContent!, /Muse.*Nada em curso.*Nada à espera.*Nada fechado/)
  assert.equal(person('claude').getAttribute('aria-expanded'), 'false')
  await click(person('gemini'))
  assert.match(panel()!.textContent!, /não consegui ler o histórico/)
  assert.doesNotMatch(panel()!.textContent!, /Nada em curso/)

  // clicar outra vez, botão de fechar e Escape
  await click(person('gemini'))
  assert.equal(panel(), null)
  await click(person('muse'))
  await click(panel()!.querySelector('.jobs-close'))
  assert.equal(panel(), null)
  assert.equal(window.document.activeElement as unknown, person('muse'))
  await click(person('claude'))
  await act(async () => { panel()!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  assert.equal(panel(), null)

  // lista do telemóvel
  await click(window.document.querySelectorAll('.status2d button')[1] as unknown as Element)
  assert.match(panel()!.querySelector('h2')!.textContent!, /Claude/)
  await act(async () => root.unmount())
})

t('sem sessão, o Office (e os trabalhos) não se abre', async () => {
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'chave-de-teste', ADMIN_EMAIL: 'admin@example.com' })
  const { proxy, config } = await import('../proxy')
  assert.ok(config.matcher.includes('/admin/:path*'))
  const r = await proxy(new NextRequest('http://localhost/admin/office'))
  assert.equal(r.status, 307)
  assert.match(r.headers.get('location')!, /\/login\?next=%2Fadmin%2Foffice$/)
})

const hold = setTimeout(() => { console.error('FALHOU: os testes não acabaram'); process.exit(1) }, 30_000)
chain.then(() => {
  clearTimeout(hold)
  console.log(`${n} testes ok`)
  // o jsdom e o cliente de sessão deixam temporizadores abertos
  process.exit(0)
})
