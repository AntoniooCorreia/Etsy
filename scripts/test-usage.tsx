/**
 * Testes da sala Usage e do cartão ao vivo no Office (sem base de dados nem rede):
 * usado/restante separados, polling leve sem IA, idade/contagem ao segundo, sem registo, validação e segurança.
 * npm run test:usage
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock } from 'node:test'
import { NextRequest } from 'next/server'
import { AGENTS, shownPresence } from '../lib/team-shared'
import {
  USAGE_POLL_MS,
  USAGE_PROVIDERS,
  apiUsageSplit,
  buildUsageSnapshot,
  cellsFor,
  formatAgeSeconds,
  formatCountdownSeconds,
  fromLisbonInput,
  measureText,
  nextLisbonMidnight,
  parseUsageForm,
  toLisbonInput,
  usageBoard,
  usageCell,
  usageSplit,
  type ApiUsage,
  type UsageBoard,
  type UsageLiveSnapshot,
  type UsageRecord,
} from '../lib/usage-shared'
import { handleUsageLiveGet } from '../app/api/admin/office/usage/route'
import { OfficeScene } from '../app/admin/office/scene'
import type { OfficeData } from '../app/admin/office/types'

let n = 0
const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn()
  n++
  console.log('ok', name)
}

const rec = (o: Partial<UsageRecord>): UsageRecord => ({
  id: 1,
  provider: 'claude',
  period: '5h',
  measure: 'usado',
  pct: 98,
  resets_at: '2026-12-22T03:50:00Z',
  observed_at: '2026-12-22T00:52:00Z',
  source: 'Painel de uso do Claude.ai',
  note: null,
  recorded_by: 'muse',
  created_at: '2026-12-22T04:00:00Z',
  ...o,
})

/** Os registos dados pelo Muse na ordem de 22/12, como estão na migração. */
const GIVEN = [
  rec({ id: 1 }),
  rec({ id: 2, period: 'semanal', pct: 71, resets_at: '2026-12-26T06:00:00Z' }),
  rec({
    id: 3,
    provider: 'antigravity_gemini',
    period: 'semanal',
    measure: 'restante',
    pct: 78,
    resets_at: '2026-12-25T12:26:00Z',
    observed_at: '2026-12-22T00:10:00Z',
    source: 'agy usage',
  }),
  rec({
    id: 4,
    provider: 'antigravity_gemini',
    measure: 'restante',
    pct: 100,
    resets_at: '2026-12-22T05:10:00Z',
    observed_at: '2026-12-22T00:10:00Z',
    source: 'agy usage',
  }),
  rec({
    id: 5,
    provider: 'antigravity_outros',
    period: 'sem_periodo',
    measure: 'indefinido',
    pct: 100,
    resets_at: null,
    observed_at: '2026-12-22T00:10:00Z',
    source: 'agy usage',
  }),
]
const at = (s: string) => new Date(s)
const NOW = at('2026-12-22T01:00:00Z')

const form = (o: Record<string, string> = {}, now = NOW) => {
  const f: Record<string, string> = {
    fornecedor: 'claude',
    periodo: '5h',
    medida: 'usado',
    percentagem: '40',
    visto_em: '2026-12-22T00:50',
    renova_em: '2026-12-22T03:50',
    fonte: 'Painel',
    nota: '',
    ...o,
  }
  return parseUsageForm((k) => f[k] ?? '', now)
}

async function main() {
  await t('sem registo: nenhum número inventado e "sem registo" nos dois lados', () => {
    const museCells = cellsFor([], 'muse', NOW)
    assert.deepEqual(museCells.map((c) => c.state), ['sem_registo', 'sem_registo', 'sem_registo'])
    for (const c of museCells) {
      const split = usageSplit(c)
      assert.equal(split.used.text, 'sem registo')
      assert.equal(split.remaining.text, 'sem registo')
      assert.equal(split.used.derived, false)
      assert.equal(split.remaining.derived, false)
    }
    const claude = cellsFor(GIVEN, 'claude', NOW)
    const diario = claude.find((c) => c.period === 'diario')!
    assert.equal(diario.state, 'sem_registo')
    assert.deepEqual([usageSplit(diario).used.text, usageSplit(diario).remaining.text], ['sem registo', 'sem registo'])
    assert.equal(usageCell('5h', rec({ measure: 'anulado', pct: null, resets_at: null }), NOW).state, 'sem_registo')
  })

  await t('manual: usado e restante sempre separados, com derivação identificada', () => {
    const c = usageCell('5h', GIVEN[0], NOW)
    assert.ok(c.state === 'manual')
    assert.deepEqual([measureText(c.record), c.derived, c.used, c.stale], ['98% usado', { label: 'restante', pct: 2 }, 98, null])
    const s1 = usageSplit(c)
    assert.deepEqual([s1.used.text, s1.used.derived, s1.remaining.text, s1.remaining.derived], ['98%', false, '2%', true])
    assert.match(s1.remaining.note!, /derivado/)

    const g = usageCell('semanal', GIVEN[2], NOW)
    assert.ok(g.state === 'manual')
    assert.deepEqual([measureText(g.record), g.derived, g.used], ['78% restante', { label: 'usado', pct: 22 }, 22])
    const s2 = usageSplit(g)
    assert.deepEqual([s2.used.text, s2.used.derived, s2.remaining.text, s2.remaining.derived], ['22%', true, '78%', false])
    assert.match(s2.used.note!, /derivado/)

    // a base de dados devolve numeric como número ou texto
    const s = usageCell('5h', rec({ pct: '33.33' as unknown as number }), NOW)
    assert.ok(s.state === 'manual' && s.derived!.pct === 66.67)
  })

  await t('sem período nem sentido indicado: não se deriva nada e explica nos dois lados', () => {
    const [c, ...rest] = cellsFor(GIVEN, 'antigravity_outros', NOW)
    assert.equal(rest.length, 0)
    assert.ok(c.state === 'manual')
    assert.deepEqual([c.period, measureText(c.record), c.derived, c.used], ['sem_periodo', '100%', null, null])
    const split = usageSplit(c)
    assert.deepEqual([split.used.text, split.remaining.text], ['não indicado', 'não indicado'])
    assert.match(split.rawNote!, /100%/)
  })

  await t('API do Gemini (app): usado e restante separados em 5h, diário e semanal', () => {
    const api: ApiUsage = { day: 1, dayCap: 4, last5h: 1, last7d: 3, readAt: NOW.toISOString() }
    const s5 = apiUsageSplit(api, '5h')
    assert.deepEqual([s5.used.text, s5.remaining.text], ['1 chamada', 'sem teto na app'])
    const sd = apiUsageSplit(api, 'diario')
    assert.equal(sd.used.text, '1 de 4 chamadas (25%)')
    assert.equal(sd.remaining.text, '3 chamadas (75%)')
    assert.equal(sd.remaining.derived, true)
    assert.match(sd.remaining.note!, /derivado/)
    const s7 = apiUsageSplit(api, 'semanal')
    assert.deepEqual([s7.used.text, s7.remaining.text], ['3 chamadas', 'sem teto na app'])
  })

  await t('idade e contagem decrescente ao segundo (cálculo local)', () => {
    const t0 = Date.parse('2026-12-22T01:00:00Z')
    assert.equal(formatAgeSeconds('2026-12-22T01:00:00Z', t0), 'há 0s')
    assert.equal(formatAgeSeconds('2026-12-22T00:59:15Z', t0), 'há 45s')
    assert.equal(formatAgeSeconds('2026-12-22T00:52:00Z', t0 + 3000), 'há 8m 3s')
    assert.equal(formatAgeSeconds('2026-12-21T23:51:57Z', t0), 'há 1h 8m 3s')
    assert.equal(formatAgeSeconds('2026-12-19T21:55:55Z', t0), 'há 2d 3h 4m 5s')
    assert.equal(formatAgeSeconds(null, t0), 'sem registo')

    assert.deepEqual(formatCountdownSeconds('2026-12-22T03:50:00Z', t0 + 1000), { text: 'renova em 2h 49m 59s', expired: false })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T01:00:01Z', t0), { text: 'renova em 1s', expired: false })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T01:00:00Z', t0), { text: 'renovou há 0s', expired: true })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T00:59:48Z', t0), { text: 'renovou há 12s', expired: true })
    assert.deepEqual(formatCountdownSeconds(null, t0), { text: 'não indicado', expired: false })

    // meia-noite de Lisboa: inverno (UTC+0) e verão (UTC+1)
    assert.equal(nextLisbonMidnight(Date.parse('2026-12-22T15:30:00Z')), '2026-12-23T00:00:00.000Z')
    assert.equal(nextLisbonMidnight(Date.parse('2026-07-01T15:30:00Z')), '2026-07-01T23:00:00.000Z')
  })

  await t('desatualizado: a janela renovou, ou o registo é velho', () => {
    const stale = (r: UsageRecord, now: string) => {
      const c = usageCell(r.period, r, at(now))
      return c.state === 'manual' ? c.stale : 'x'
    }
    assert.equal(stale(GIVEN[0], '2026-12-22T02:51:00Z'), null)
    assert.match(stale(GIVEN[0], '2026-12-22T02:53:00Z')!, /mais de 2 h/)
    assert.match(stale(GIVEN[0], '2026-12-22T03:50:00Z')!, /renovou/)
    assert.equal(stale(GIVEN[1], '2026-12-23T23:00:00Z'), null)
    assert.match(stale(GIVEN[1], '2026-12-24T01:00:00Z')!, /mais de 48 h/)
  })

  await t('horas de Lisboa: inverno, verão e hora que não existe', () => {
    assert.equal(fromLisbonInput('2026-12-22T00:52')!.toISOString(), '2026-12-22T00:52:00.000Z')
    assert.equal(fromLisbonInput('2026-07-01T12:00')!.toISOString(), '2026-07-01T11:00:00.000Z')
    assert.equal(toLisbonInput(at('2026-07-01T11:00:00Z')), '2026-07-01T12:00')
    for (const bad of ['', '2026-02-31T10:00', '2026-03-29T01:30', '22/12/2026']) assert.equal(fromLisbonInput(bad), null, bad)
  })

  await t('registo manual: válido, com fonte e hora obrigatórias e valores dentro dos limites', () => {
    const ok = form({ percentagem: '40,5', nota: ' a\n b ' })
    assert.ok(ok.ok)
    assert.deepEqual(ok.record, {
      provider: 'claude',
      period: '5h',
      measure: 'usado',
      pct: 40.5,
      resets_at: '2026-12-22T03:50:00.000Z',
      observed_at: '2026-12-22T00:50:00.000Z',
      source: 'Painel',
      note: 'a b',
    })
    assert.ok(form({ renova_em: '' }).ok)
    const bad: Record<string, string>[] = [
      { fornecedor: 'outro' },
      { periodo: 'mensal' },
      { periodo: 'sem_periodo' },
      { fornecedor: 'antigravity_outros' },
      { medida: 'indefinido' },
      { medida: '' },
      { percentagem: '101' },
      { percentagem: '-1' },
      { percentagem: '' },
      { percentagem: '1e1' },
      { percentagem: '40.123' },
      { percentagem: 'NaN' },
      { fonte: ' ' },
      { fonte: 'x'.repeat(201) },
      { nota: 'x'.repeat(301) },
      { visto_em: '' },
      { visto_em: '2026-12-22T02:00' },
      { renova_em: '2026-12-22T00:40' },
      { renova_em: '2026-12-22T09:00' },
      { renova_em: 'amanhã' },
    ]
    for (const b of bad) assert.equal(form(b).ok, false, JSON.stringify(b))
    const cut = form({ medida: 'anulado', percentagem: '', renova_em: '' })
    assert.ok(cut.ok && cut.record.pct === null)
  })

  const board = usageBoard(GIVEN, { day: 1, dayCap: 4, last5h: 1, last7d: 2, readAt: NOW.toISOString() }, at('2026-12-22T04:00:00Z'))
  await t('quadro: todos os fornecedores, com sem registo e desatualizado', () => {
    assert.deepEqual(board.rows.map((r) => r.key), [...USAGE_PROVIDERS])
    assert.ok(board.rows[0].cells.every((c) => c.empty))
    assert.deepEqual(board.rows[1].cells.map((c) => [c.text, c.stale]), [
      ['98% usado', true],
      ['sem registo', false],
      ['71% usado', false],
    ])
  })

  await t('endpoint /api/admin/office/usage: autenticado, sem cache, resposta pequena e sem IA', async () => {
    const snap1 = buildUsageSnapshot({
      records: GIVEN,
      recordsError: false,
      api: { day: 1, dayCap: 4, last5h: 1, last7d: 2, readAt: NOW.toISOString() },
      apiError: false,
      serverNow: NOW.toISOString(),
    })

    // sem sessão -> 401
    const r401 = await handleUsageLiveGet(new Request('http://localhost/api/admin/office/usage'), {
      isAdmin: async () => false,
      readSnapshot: async () => {
        throw new Error('não deve ler BD sem sessão')
      },
      now: () => NOW,
    })
    assert.equal(r401.status, 401)
    assert.equal(r401.headers.get('cache-control'), 'private, no-store')

    // com sessão -> 200 completo
    const r200 = await handleUsageLiveGet(new Request('http://localhost/api/admin/office/usage'), {
      isAdmin: async () => true,
      readSnapshot: async () => snap1,
      now: () => NOW,
    })
    assert.equal(r200.status, 200)
    assert.equal(r200.headers.get('cache-control'), 'private, no-store')
    const b200 = (await r200.json()) as UsageLiveSnapshot
    assert.equal(b200.v, snap1.v)
    assert.equal(b200.records?.length, GIVEN.length)

    // com ?v= igual -> resposta mínima { same: true }
    const later = at('2026-12-22T01:00:03Z')
    const snapSame = buildUsageSnapshot({
      records: GIVEN,
      recordsError: false,
      api: { day: 1, dayCap: 4, last5h: 1, last7d: 2, readAt: later.toISOString() },
      apiError: false,
      serverNow: later.toISOString(),
    })
    assert.equal(snapSame.v, snap1.v)
    const rSame = await handleUsageLiveGet(new Request(`http://localhost/api/admin/office/usage?v=${snap1.v}`), {
      isAdmin: async () => true,
      readSnapshot: async () => snapSame,
      now: () => later,
    })
    assert.equal(rSame.status, 200)
    const bSame = (await rSame.json()) as Record<string, unknown>
    assert.deepEqual(bSame, { same: true, v: snap1.v, serverNow: later.toISOString(), apiReadAt: later.toISOString() })

    // falha total de BD -> 500
    const r500 = await handleUsageLiveGet(new Request('http://localhost/api/admin/office/usage'), {
      isAdmin: async () => true,
      readSnapshot: async () =>
        buildUsageSnapshot({ records: null, recordsError: true, api: null, apiError: true, serverNow: NOW.toISOString() }),
      now: () => NOW,
    })
    assert.equal(r500.status, 500)

    // garantia estática (código sem comentários): zero chamadas a modelos de IA e zero router.refresh na sala Usage
    const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const routeSrc = stripComments(readFileSync('app/api/admin/office/usage/route.ts', 'utf8'))
    const usageLibSrc = stripComments(readFileSync('lib/usage.ts', 'utf8'))
    const pageSrc = stripComments(readFileSync('app/admin/office/usage/page.tsx', 'utf8'))
    const hookSrc = stripComments(readFileSync('app/admin/office/usage/use-usage-live.ts', 'utf8'))
    for (const src of [routeSrc, usageLibSrc, hookSrc]) {
      assert.doesNotMatch(src, /generativelanguage|anthropic|openai|askGemini|runJob/i)
    }
    assert.doesNotMatch(pageSrc, /LiveRefresh|router\.refresh|useRouter/)
    assert.doesNotMatch(hookSrc, /useRouter|router\.refresh/)
  })

  await t('sem sessão a sala e a API não se abrem', async () => {
    Object.assign(process.env, {
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'chave-de-teste',
      ADMIN_EMAIL: 'admin@example.com',
    })
    const { proxy } = await import('../proxy')
    for (const method of ['GET', 'POST']) {
      const r = await proxy(new NextRequest('http://localhost/admin/office/usage', { method }))
      assert.equal(r.status, 307)
      assert.match(r.headers.get('location')!, /\/login/)
    }
    const apiRes = await proxy(new NextRequest('http://localhost/api/admin/office/usage', { method: 'GET' }))
    assert.equal(apiRes.status, 401)
  })

  await t('quadro clicável na planta 2D: é um link para a sala, com nome para leitores de ecrã', async () => {
    const { JSDOM } = await import('jsdom')
    const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
    Object.assign(globalThis, {
      window,
      self: window,
      document: window.document,
      localStorage: window.localStorage,
      HTMLElement: window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    })
    window.localStorage.setItem('office-view', '2d')
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const same = <T,>(v: T) => ({ muse: v, claude: v, gemini: v })
    const data = (usage: UsageBoard | null): OfficeData => ({
      presence: AGENTS.map((a) => shownPresence(a, undefined, NOW)),
      jobs: same({ items: [], failed: [] }),
      tokens: same(true),
      calls: same(0),
      enabled: same(true),
      paused: false,
      kpis: null,
      usage,
      now: NOW.toISOString(),
    })
    const root = createRoot(window.document.getElementById('app') as unknown as Element)
    await act(async () => root.render(<OfficeScene data={data(board)} />))
    const link = window.document.querySelector('a.usage2d')!
    assert.equal(link.getAttribute('href'), '/admin/office/usage')
    assert.match(link.getAttribute('aria-label')!, /Usage/)
    assert.match(link.textContent!, /98% usado/)
    await act(async () => root.render(<OfficeScene data={data(null)} />))
    assert.match(window.document.querySelector('a.usage2d')!.textContent!, /sem leitura/)
    await act(async () => root.unmount())
  })

  await t('cartão Usage e sala /admin/office/usage: polling leve sem IA, relógio/idade/contagem ao segundo, backoff e 401', async () => {
    const { JSDOM } = await import('jsdom')
    const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
    Object.assign(globalThis, {
      window,
      self: window,
      document: window.document,
      localStorage: window.localStorage,
      HTMLElement: window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    })

    const T0 = Date.parse('2026-12-22T01:00:00Z')
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 })

    let visible = true
    Object.defineProperty(window.document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') })

    const makeSnap = (dayCalls: number, records: UsageRecord[] = GIVEN, includeHistory = false): UsageLiveSnapshot => {
      const nowIso = new Date(Date.now()).toISOString()
      return buildUsageSnapshot({
        records,
        recordsError: false,
        api: { day: dayCalls, dayCap: 4, last5h: dayCalls, last7d: dayCalls + 1, readAt: nowIso },
        apiError: false,
        ...(includeHistory ? { history: records, historyError: false } : {}),
        serverNow: nowIso,
      })
    }

    const calls: string[] = []
    let answer: () => { status: number; body: unknown } = () => {
      const s = makeSnap(1)
      return { status: 200, body: { same: true, v: s.v, serverNow: s.serverNow, apiReadAt: s.api!.readAt } }
    }
    globalThis.fetch = (async (u: string | URL | Request) => {
      const url = typeof u === 'string' ? u : u instanceof URL ? u.toString() : u.url
      calls.push(url)
      const { status, body } = answer()
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch

    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { UsageCard } = await import('../app/admin/office/usage/board')
    const { UsageRoomLive } = await import('../app/admin/office/usage/room-live')

    const flush = () =>
      act(async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve()
        await new Promise((r) => setImmediate(r))
      })
    const waitSec = async (sec: number) => {
      for (let i = 0; i < sec; i++) {
        await act(async () => mock.timers.tick(1000))
        await flush()
      }
    }
    const show = async (v: boolean) => {
      visible = v
      await act(async () => void window.document.dispatchEvent(new window.Event('visibilitychange')))
      await flush()
    }

    /* ---- 1. Cartão Usage no Office ---- */
    const root = createRoot(window.document.getElementById('app') as unknown as Element)
    await act(async () => root.render(<UsageCard initial={makeSnap(1)} />))
    await flush()

    assert.equal(calls.length, 1)
    assert.ok(calls.every((u) => u.startsWith('/api/admin/office/usage?')))

    const cardText = () => window.document.body.textContent!
    assert.match(cardText(), /Ao vivo \(sem IA\)/)
    assert.match(cardText(), /Usado:\s*98%/)
    assert.match(cardText(), /Restante:\s*2%\s*\(derivado\)/)
    assert.match(cardText(), /Usado:\s*sem registo.*Restante:\s*sem registo/)
    assert.match(cardText(), /visto há 8m 0s/)
    assert.match(cardText(), /renova em 2h 50m 0s/)

    // 1s e 2s depois: relógio, idade e contagem mexem ao segundo SEM novos pedidos ao servidor
    await waitSec(1)
    assert.equal(calls.length, 1)
    assert.match(cardText(), /há 1s/)
    assert.match(cardText(), /visto há 8m 1s/)
    assert.match(cardText(), /renova em 2h 49m 59s/)

    await waitSec(1)
    assert.equal(calls.length, 1)
    assert.match(cardText(), /há 2s/)
    assert.match(cardText(), /visto há 8m 2s/)
    assert.match(cardText(), /renova em 2h 49m 58s/)

    // aos 30 s (USAGE_POLL_MS): novo pedido leve apanha contador da API Gemini atualizado (2 de 4)
    answer = () => ({ status: 200, body: makeSnap(2) })
    await waitSec(USAGE_POLL_MS / 1000 - 2)
    assert.equal(calls.length, 2)
    assert.match(cardText(), /2 de 4 chamadas \(50%\)/)
    assert.match(cardText(), /2 chamadas \(50%\)\s*\(derivado\)/)

    // separador escondido -> pausa e zero pedidos
    await show(false)
    assert.match(cardText(), /Em pausa/)
    const pausedCalls = calls.length
    await waitSec(30)
    assert.equal(calls.length, pausedCalls)

    // ao voltar visível -> pergunta logo
    answer = () => {
      const s = makeSnap(2)
      return { status: 200, body: { same: true, v: s.v, serverNow: s.serverNow, apiReadAt: s.api!.readAt } }
    }
    await show(true)
    assert.equal(calls.length, pausedCalls + 1)

    // falha 500 -> backoff (60s na 1ª falha, não pergunta antes) e mantém valores
    answer = () => ({ status: 500, body: { error: 'erro' } })
    const beforeFail = calls.length
    await waitSec(USAGE_POLL_MS / 1000)
    assert.equal(calls.length, beforeFail + 1)
    assert.match(cardText(), /Sem ligação ao servidor/)
    assert.match(cardText(), /2 de 4 chamadas/)
    await waitSec(59)
    assert.equal(calls.length, beforeFail + 1)
    await waitSec(1)
    assert.equal(calls.length, beforeFail + 2)

    // 401 sessão expirada -> pára em definitivo mesmo mudando visibilidade
    answer = () => ({ status: 401, body: { error: 'Não autenticado' } })
    await waitSec(120)
    const stoppedCalls = calls.length
    assert.match(cardText(), /Sessão terminada/)
    await waitSec(30)
    await show(false)
    await show(true)
    assert.equal(calls.length, stoppedCalls)

    await act(async () => root.unmount())

    /* ---- 2. Sala /admin/office/usage (com expiração ao segundo em resets_at) ---- */
    calls.length = 0
    const soonReset = rec({
      id: 99,
      provider: 'claude',
      period: '5h',
      measure: 'usado',
      pct: 60,
      observed_at: new Date(Date.now() - 10_000).toISOString(),
      resets_at: new Date(Date.now() + 2_000).toISOString(),
    })
    const initialRoom = makeSnap(1, [soonReset], true)
    answer = () => {
      const s = makeSnap(1, [soonReset], true)
      return { status: 200, body: { same: true, v: s.v, serverNow: s.serverNow, apiReadAt: s.api!.readAt } }
    }

    const root2 = createRoot(window.document.getElementById('app') as unknown as Element)
    await act(async () => root2.render(<UsageRoomLive initial={initialRoom} />))
    await flush()

    assert.equal(calls.length, 1)
    assert.match(calls[0], /historico=1/)
    assert.match(cardText(), /Usado60%registado/)
    assert.match(cardText(), /Restante40%derivado: 100 − usado/)
    assert.match(cardText(), /Usadosem registosem número registado.*Restantesem registosem número registado/)
    assert.match(cardText(), /renova em 2s/)
    assert.doesNotMatch(cardText(), /a janela já renovou/)

    // 2 segundos depois: sem pedido novo, contagem passa a "renovou há 0s" e marca desatualizado
    await waitSec(2)
    assert.equal(calls.length, 1)
    assert.match(cardText(), /renovou há 0s/)
    assert.match(cardText(), /a janela já renovou/)

    // no poll seguinte (30s): apanha novo registo manual no histórico sem reload
    const freshRec = rec({
      id: 100,
      provider: 'muse',
      period: 'diario',
      measure: 'restante',
      pct: 80,
      observed_at: new Date(Date.now()).toISOString(),
      resets_at: null,
      source: 'Registo manual teste',
    })
    answer = () => ({ status: 200, body: makeSnap(1, [soonReset, freshRec], true) })
    await waitSec(USAGE_POLL_MS / 1000 - 2)
    assert.equal(calls.length, 2)
    assert.match(cardText(), /Usado20%derivado: 100 − restante/)
    assert.match(cardText(), /Restante80%registado/)
    assert.match(cardText(), /Registo manual teste/)

    await act(async () => root2.unmount())
    mock.timers.reset()
  })

  console.log(`${n} testes ok (as regras da base de dados: scripts/test-usage-db.sql)`)
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
