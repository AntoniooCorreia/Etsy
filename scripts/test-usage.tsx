/**
 * Testes da sala Usage, cartão ao vivo no Office, cache partilhada e endpoint Sala /api/sala/usage (sem BD nem rede):
 * janelas reais por agente, ausência de "sem registo"/"desatualizado", janela renovada a aguardar leitura,
 * polling 5s sem IA, cache 15s com deduplicação, idade/contagem ao segundo, validação e segurança.
 * npm run test:usage
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock } from 'node:test'
import { NextRequest } from 'next/server'
import { AGENTS, shownPresence } from '../lib/team-shared'
import {
  PROVIDER_PERIODS,
  USAGE_POLL_MS,
  USAGE_PROVIDERS,
  USAGE_SERVER_CACHE_MS,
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
  type NewRecord,
  type UsageBoard,
  type UsageLiveSnapshot,
  type UsageRecord,
} from '../lib/usage-shared'
import { createUsageSnapshotCache } from '../lib/usage'
import { handleUsageLiveGet } from '../app/api/admin/office/usage/route'
import { handleSalaUsageGet, handleSalaUsagePost, type SalaUsageDeps } from '../app/api/sala/usage/route'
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

const GIVEN: UsageRecord[] = [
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
    period: '5h',
    measure: 'restante',
    pct: 100,
    resets_at: '2026-12-22T05:10:00Z',
    observed_at: '2026-12-22T00:10:00Z',
    source: 'agy usage',
  }),
  rec({
    id: 5,
    provider: 'antigravity_outros',
    period: 'semanal',
    measure: 'restante',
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
  await t('janelas reais por agente: sem célula diária vazia', () => {
    assert.deepEqual([...PROVIDER_PERIODS.muse], ['semanal'])
    assert.deepEqual([...PROVIDER_PERIODS.claude], ['5h', 'semanal'])
    assert.deepEqual([...PROVIDER_PERIODS.antigravity_gemini], ['5h', 'semanal'])
    assert.deepEqual([...PROVIDER_PERIODS.antigravity_outros], ['5h', 'semanal'])

    assert.deepEqual(
      cellsFor([], 'muse', NOW).map((c) => c.period),
      ['semanal'],
    )
    assert.deepEqual(
      cellsFor(GIVEN, 'claude', NOW).map((c) => c.period),
      ['5h', 'semanal'],
    )
    assert.deepEqual(
      cellsFor(GIVEN, 'antigravity_gemini', NOW).map((c) => c.period),
      ['5h', 'semanal'],
    )
    assert.deepEqual(
      cellsFor(GIVEN, 'antigravity_outros', NOW).map((c) => c.period),
      ['5h', 'semanal'],
    )
  })

  await t('sem leitura atual: nenhum número inventado e "a aguardar leitura" nos dois lados', () => {
    const museCells = cellsFor([], 'muse', NOW)
    assert.deepEqual(museCells.map((c) => c.state), ['aguardar'])
    const split = usageSplit(museCells[0])
    assert.equal(split.used.text, 'a aguardar leitura')
    assert.equal(split.remaining.text, 'a aguardar leitura')
    assert.equal(split.used.derived, false)
    assert.equal(split.remaining.derived, false)
    assert.equal(usageCell('5h', rec({ measure: 'anulado', pct: null, resets_at: null }), NOW).state, 'aguardar')
  })

  await t('manual: usado e restante sempre separados, com derivação identificada', () => {
    const c = usageCell('5h', GIVEN[0], NOW)
    assert.ok(c.state === 'manual')
    assert.deepEqual([measureText(c.record), c.derived, c.used], ['98% usado', { label: 'restante', pct: 2 }, 98])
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

  await t('janela renovada: não mostra percentagem antiga como atual e passa a aguardar leitura', () => {
    // antes do reset: mantém o valor
    const beforeReset = usageCell('5h', GIVEN[0], at('2026-12-22T02:51:00Z'))
    assert.equal(beforeReset.state, 'manual')
    assert.equal(usageSplit(beforeReset).used.text, '98%')

    // no instante ou depois do reset: passa a aguardar leitura e guarda lastRecord como referência
    const afterReset = usageCell('5h', GIVEN[0], at('2026-12-22T03:50:00Z'))
    assert.equal(afterReset.state, 'aguardar')
    assert.ok(afterReset.lastRecord)
    assert.equal(afterReset.lastRecord.pct, 98)
    const split = usageSplit(afterReset)
    assert.equal(split.used.text, 'a aguardar leitura')
    assert.equal(split.remaining.text, 'a aguardar leitura')

    // leitura velha dentro da janela semanal, ou sem hora de renovação: o valor atual é desconhecido
    const oldWeekly = usageCell('semanal', GIVEN[1], at('2026-12-24T01:00:00Z'))
    assert.ok(oldWeekly.state === 'aguardar')
    assert.deepEqual([oldWeekly.why, oldWeekly.lastRecord!.pct], ['antiga', 71])
    assert.equal(usageSplit(oldWeekly).used.text, 'a aguardar leitura')
    const noReset = usageCell('semanal', { ...GIVEN[1], resets_at: null }, at('2026-12-28T11:33:00Z'))
    assert.ok(noReset.state === 'aguardar' && noReset.why === 'antiga')
  })

  await t('API do Gemini (app): mantém 5h, diário e semanal reais com usado/restante separados', () => {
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
    assert.equal(formatAgeSeconds(null, t0), 'a aguardar leitura')

    assert.deepEqual(formatCountdownSeconds('2026-12-22T03:50:00Z', t0 + 1000), { text: 'renova em 2h 49m 59s', expired: false })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T01:00:01Z', t0), { text: 'renova em 1s', expired: false })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T01:00:00Z', t0), { text: 'renovou há 0s', expired: true })
    assert.deepEqual(formatCountdownSeconds('2026-12-22T00:59:48Z', t0), { text: 'renovou há 12s', expired: true })
    assert.deepEqual(formatCountdownSeconds(null, t0), { text: 'não indicado', expired: false })

    // meia-noite de Lisboa: inverno (UTC+0) e verão (UTC+1)
    assert.equal(nextLisbonMidnight(Date.parse('2026-12-22T15:30:00Z')), '2026-12-23T00:00:00.000Z')
    assert.equal(nextLisbonMidnight(Date.parse('2026-07-01T15:30:00Z')), '2026-07-01T23:00:00.000Z')
  })

  await t('horas de Lisboa: inverno, verão e hora que não existe', () => {
    assert.equal(fromLisbonInput('2026-12-22T00:52')!.toISOString(), '2026-12-22T00:52:00.000Z')
    assert.equal(fromLisbonInput('2026-07-01T12:00')!.toISOString(), '2026-07-01T11:00:00.000Z')
    assert.equal(toLisbonInput(at('2026-07-01T11:00:00Z')), '2026-07-01T12:00')
    for (const bad of ['', '2026-02-31T10:00', '2026-03-29T01:30', '22/12/2026']) assert.equal(fromLisbonInput(bad), null, bad)
  })

  await t('registo manual: coerente com janelas reais por agente', () => {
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
    assert.ok(form({ fornecedor: 'muse', periodo: 'semanal', renova_em: '' }).ok)
    assert.ok(form({ fornecedor: 'antigravity_outros', periodo: '5h', medida: 'restante', renova_em: '' }).ok)
    assert.ok(form({ fornecedor: 'antigravity_outros', periodo: 'semanal', medida: 'restante', renova_em: '' }).ok)

    const bad: Record<string, string>[] = [
      { fornecedor: 'outro' },
      { periodo: 'diario' },
      { fornecedor: 'muse', periodo: '5h' },
      { fornecedor: 'muse', periodo: 'diario' },
      { periodo: 'mensal' },
      { periodo: 'sem_periodo' },
      { fornecedor: 'antigravity_outros', periodo: 'sem_periodo' },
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

  // às 04:00Z, claude 5h (reset 03:50Z) já renovou -> a aguardar leitura; claude semanal (71%) mantém-se
  const board = usageBoard(GIVEN, { day: 1, dayCap: 4, last5h: 1, last7d: 2, readAt: NOW.toISOString() }, at('2026-12-22T04:00:00Z'))
  await t('quadro (2D/3D): todos os fornecedores com janelas reais, sem "sem registo" nem "desatualizado"', () => {
    assert.deepEqual(board.rows.map((r) => r.key), [...USAGE_PROVIDERS])
    assert.deepEqual(
      board.rows[0].cells.map((c) => [c.period, c.text, c.empty]),
      [['semanal', 'a aguardar leitura', true]],
    )
    assert.deepEqual(
      board.rows[1].cells.map((c) => [c.period, c.text, c.empty]),
      [
        ['5h', 'a aguardar leitura', true],
        ['semanal', '71% usado', false],
      ],
    )
    const serialized = JSON.stringify(board)
    assert.doesNotMatch(serialized, /sem registo|desatualizad/i)
  })

  await t('cache partilhada no servidor (~15s): não relê BD dentro da janela, deduplica em curso e invalida ao gravar', async () => {
    assert.equal(USAGE_SERVER_CACHE_MS, 15_000)
    assert.equal(USAGE_POLL_MS, 5_000)

    let dbReads = 0
    let releaseFirst: (() => void) | null = null
    const cache = createUsageSnapshotCache(async ({ includeHistory, now }) => {
      dbReads++
      if (dbReads === 1) {
        await new Promise<void>((r) => {
          releaseFirst = r
        })
      }
      return buildUsageSnapshot({
        records: GIVEN,
        recordsError: false,
        api: { day: dbReads, dayCap: 4, last5h: dbReads, last7d: dbReads, readAt: now.toISOString() },
        apiError: false,
        ...(includeHistory ? { history: GIVEN, historyError: false } : {}),
        serverNow: now.toISOString(),
      })
    }, 15_000)

    // 2 pedidos concorrentes -> apenas 1 leitura à BD (deduplicação)
    const p1 = cache.get({ includeHistory: false, now: at('2026-12-22T01:00:00Z') })
    const p2 = cache.get({ includeHistory: false, now: at('2026-12-22T01:00:01Z') })
    assert.equal(dbReads, 1)
    releaseFirst!()
    const [s1, s2] = await Promise.all([p1, p2])
    assert.equal(dbReads, 1)
    assert.equal(s1.serverNow, '2026-12-22T01:00:00.000Z')
    assert.equal(s2.serverNow, '2026-12-22T01:00:00.000Z')

    // segunda leitura aos +10s (< 15s) -> serve da cache sem reler BD, mantém serverNow real (não finge frescura)
    const s3 = await cache.get({ includeHistory: false, now: at('2026-12-22T01:00:10Z') })
    assert.equal(dbReads, 1)
    assert.equal(s3.serverNow, '2026-12-22T01:00:00.000Z')

    // leitura aos +15s (>= 15s) -> relê BD e atualiza serverNow
    const s4 = await cache.get({ includeHistory: false, now: at('2026-12-22T01:00:15Z') })
    assert.equal(dbReads, 2)
    assert.equal(s4.serverNow, '2026-12-22T01:00:15.000Z')

    // invalidação ao gravar -> próxima leitura dentro de 15s relê BD imediatamente
    cache.invalidate()
    const s5 = await cache.get({ includeHistory: false, now: at('2026-12-22T01:00:16Z') })
    assert.equal(dbReads, 3)
    assert.equal(s5.serverNow, '2026-12-22T01:00:16.000Z')
  })

  await t('endpoint /api/sala/usage: auth, permissões por provider, validação, prefixo e invalidação de cache', async () => {
    const saved: UsageRecord[] = []
    let invalidations = 0
    const touched: string[] = []
    const makeDeps = (agent: 'muse' | 'claude' | 'gemini' | null): SalaUsageDeps => ({
      agentFromRequest: () => agent,
      listCurrent: async () => [...GIVEN, ...saved],
      saveRecord: async (r: NewRecord) => {
        const row: UsageRecord = {
          id: 100 + saved.length,
          ...r,
          recorded_by: 'muse',
          created_at: NOW.toISOString(),
        }
        saved.push(row)
        return row
      },
      invalidateCache: () => {
        invalidations++
      },
      touchPresence: async (a) => {
        touched.push(a)
      },
      now: () => NOW,
    })

    // 401 sem token (GET e POST)
    const g401 = await handleSalaUsageGet(new Request('http://localhost/api/sala/usage'), makeDeps(null))
    assert.equal(g401.status, 401)
    const p401 = await handleSalaUsagePost(
      new Request('http://localhost/api/sala/usage', { method: 'POST', body: JSON.stringify({}) }),
      makeDeps(null),
    )
    assert.equal(p401.status, 401)
    assert.deepEqual(touched, [])

    // GET com token -> 200 com registos atuais e toca presença
    const g200 = await handleSalaUsageGet(new Request('http://localhost/api/sala/usage'), makeDeps('muse'))
    assert.equal(g200.status, 200)
    assert.deepEqual(touched, ['muse'])
    const gBody = (await g200.json()) as { registos: UsageRecord[] }
    assert.equal(gBody.registos.length, GIVEN.length)

    const post = (agent: 'muse' | 'claude' | 'gemini', body: unknown) =>
      handleSalaUsagePost(
        new Request('http://localhost/api/sala/usage', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        makeDeps(agent),
      )

    // 403 provider alheio
    assert.equal(
      (await post('claude', { provider: 'muse', period: 'semanal', measure: 'usado', pct: 50, source: 'teste' })).status,
      403,
    )
    assert.equal(
      (await post('claude', { provider: 'antigravity_gemini', period: '5h', measure: 'restante', pct: 80, source: 'teste' })).status,
      403,
    )
    assert.equal(
      (await post('gemini', { provider: 'claude', period: '5h', measure: 'usado', pct: 40, source: 'teste' })).status,
      403,
    )
    assert.equal(
      (await post('gemini', { provider: 'muse', period: 'semanal', measure: 'usado', pct: 40, source: 'teste' })).status,
      403,
    )

    // 400 validação
    const badPayloads = [
      { provider: 'invalido', period: 'semanal', measure: 'usado', pct: 10, source: 'ok' },
      { provider: 'muse', period: '5h', measure: 'usado', pct: 10, source: 'ok' },
      { provider: 'muse', period: 'diario', measure: 'usado', pct: 10, source: 'ok' },
      { provider: 'claude', period: 'diario', measure: 'usado', pct: 10, source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'anulado', pct: 10, source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'indefinido', pct: 10, source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'usado', pct: 101, source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'usado', pct: -1, source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'usado', pct: '50', source: 'ok' },
      { provider: 'claude', period: '5h', measure: 'usado', pct: 50, source: 'x' },
      { provider: 'claude', period: '5h', measure: 'usado', pct: 50, source: 'ok', resets_at: '2026-12-22T00:30:00Z' }, // passado
      { provider: 'claude', period: '5h', measure: 'usado', pct: 50, source: 'ok', resets_at: '2026-12-25T00:00:00Z' }, // fora de 5h
      { provider: 'claude', period: '5h', measure: 'usado', pct: 50, source: 'ok', resets_at: 'sem-fuso' },
    ]
    for (const p of badPayloads) {
      assert.equal((await post('muse', p)).status, 400, JSON.stringify(p))
    }

    // 201 sucesso: gemini reporta antigravity_gemini e antigravity_outros; claude reporta claude; muse reporta qualquer
    const okGem = await post('gemini', {
      provider: 'antigravity_gemini',
      period: '5h',
      measure: 'restante',
      pct: 92,
      resets_at: '2026-12-22T05:00:00Z',
      source: 'agy usage 2026-12-23',
    })
    assert.equal(okGem.status, 201)
    const gemBody = (await okGem.json()) as { ok: boolean; registo: UsageRecord }
    assert.equal(gemBody.registo.observed_at, NOW.toISOString())
    assert.equal(gemBody.registo.recorded_by, 'muse')
    assert.equal(gemBody.registo.source, 'gemini: agy usage 2026-12-23')
    assert.equal(invalidations, 1)

    const okGemOutros = await post('gemini', {
      provider: 'antigravity_outros',
      period: 'semanal',
      measure: 'restante',
      pct: 100,
      source: 'agy usage 2026-12-23',
    })
    assert.equal(okGemOutros.status, 201)
    assert.equal(invalidations, 2)

    const okClaude = await post('claude', {
      provider: 'claude',
      period: '5h',
      measure: 'usado',
      pct: 12,
      resets_at: '2026-12-22T04:00:00Z',
      source: 'Claude CLI',
    })
    assert.equal(okClaude.status, 201)
    const claudeBody = (await okClaude.json()) as { registo: UsageRecord }
    assert.equal(claudeBody.registo.source, 'claude: Claude CLI')

    const okMuse = await post('muse', {
      provider: 'muse',
      period: 'semanal',
      measure: 'usado',
      pct: 75,
      resets_at: '2026-12-24T11:45:00Z',
      source: 'Muse subscription-status 2026-12-23',
    })
    assert.equal(okMuse.status, 201)
    assert.equal(invalidations, 4)
  })

  await t('endpoint /api/admin/office/usage: autenticado, sem cache HTTP, resposta pequena e sem IA', async () => {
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

    // garantia estática: zero chamadas a IA, zero router.refresh e ausência de "sem registo"/"desatualizado" na UI Usage (cartão, sala, 2D, 3D)
    const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const routeSrc = stripComments(readFileSync('app/api/admin/office/usage/route.ts', 'utf8'))
    const salaRouteSrc = stripComments(readFileSync('app/api/sala/usage/route.ts', 'utf8'))
    const usageLibSrc = stripComments(readFileSync('lib/usage.ts', 'utf8'))
    const sharedSrc = stripComments(readFileSync('lib/usage-shared.ts', 'utf8'))
    const pageSrc = stripComments(readFileSync('app/admin/office/usage/page.tsx', 'utf8'))
    const hookSrc = stripComments(readFileSync('app/admin/office/usage/use-usage-live.ts', 'utf8'))
    const boardSrc = stripComments(readFileSync('app/admin/office/usage/board.tsx', 'utf8'))
    const partsSrc = stripComments(readFileSync('app/admin/office/usage/parts.tsx', 'utf8'))
    const roomSrc = stripComments(readFileSync('app/admin/office/usage/room-live.tsx', 'utf8'))
    const sceneSrc = stripComments(readFileSync('app/admin/office/scene.tsx', 'utf8'))
    const worldSrc = stripComments(readFileSync('app/admin/office/3d/world.ts', 'utf8'))

    for (const src of [routeSrc, salaRouteSrc, usageLibSrc, hookSrc]) {
      assert.doesNotMatch(src, /generativelanguage|anthropic|openai|askGemini|runJob/i)
    }
    assert.doesNotMatch(pageSrc, /LiveRefresh|router\.refresh|useRouter/)
    assert.doesNotMatch(hookSrc, /useRouter|router\.refresh/)
    for (const uiSrc of [sharedSrc, boardSrc, partsSrc, roomSrc, sceneSrc, worldSrc]) {
      assert.doesNotMatch(uiSrc, /sem registo|desatualizad/i)
    }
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

  await t('quadro clicável na planta 2D: sem rótulos proibidos e mostra "a aguardar leitura"', async () => {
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
    assert.match(link.textContent!, /71% usado/)
    assert.match(link.textContent!, /a aguardar leitura/)
    assert.doesNotMatch(link.textContent!, /98% usado/)
    assert.doesNotMatch(link.textContent!, /sem registo|desatualizad/i)
    await act(async () => root.render(<OfficeScene data={data(null)} />))
    assert.match(window.document.querySelector('a.usage2d')!.textContent!, /sem leitura/)
    await act(async () => root.unmount())
  })

  await t('cartão Usage e sala /admin/office/usage: polling 5s sem IA, relógio/idade/contagem ao segundo, janela renovada, backoff e 401', async () => {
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

    const makeSnap = (dayCalls: number, records: UsageRecord[] = GIVEN, includeHistory = false, serverNowOverride?: string): UsageLiveSnapshot => {
      const nowIso = serverNowOverride ?? new Date(Date.now()).toISOString()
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
    assert.match(cardText(), /Ao vivo \(sem IA\) · relógio ao segundo · dados relidos a cada ~15 s no servidor/)
    assert.match(cardText(), /Usado:\s*98%/)
    assert.match(cardText(), /Restante:\s*2%\s*\(derivado\)/)
    assert.match(cardText(), /Usado:\s*a aguardar leitura.*Restante:\s*a aguardar leitura/)
    assert.match(cardText(), /última leitura há 8m 0s/)
    assert.match(cardText(), /renova em 2h 50m 0s/)
    assert.doesNotMatch(cardText(), /sem registo|desatualizad/i)

    // 1s e 2s depois: relógio, idade e contagem mexem ao segundo SEM novos pedidos ao servidor
    await waitSec(1)
    assert.equal(calls.length, 1)
    assert.match(cardText(), /há 1s/)
    assert.match(cardText(), /última leitura há 8m 1s/)
    assert.match(cardText(), /renova em 2h 49m 59s/)

    await waitSec(1)
    assert.equal(calls.length, 1)
    assert.match(cardText(), /há 2s/)
    assert.match(cardText(), /última leitura há 8m 2s/)
    assert.match(cardText(), /renova em 2h 49m 58s/)

    // aos 5 s (USAGE_POLL_MS): novo pedido leve apanha contador da API Gemini atualizado (2 de 4)
    answer = () => ({ status: 200, body: makeSnap(2) })
    await waitSec(USAGE_POLL_MS / 1000 - 2)
    assert.equal(calls.length, 2)
    assert.match(cardText(), /2 de 4 chamadas \(50%\)/)
    assert.match(cardText(), /2 chamadas \(50%\)\s*\(derivado\)/)

    // separador escondido -> pausa e zero pedidos
    await show(false)
    assert.match(cardText(), /Em pausa/)
    const pausedCalls = calls.length
    await waitSec(15)
    assert.equal(calls.length, pausedCalls)

    // ao voltar visível -> pergunta logo
    answer = () => {
      const s = makeSnap(2)
      return { status: 200, body: { same: true, v: s.v, serverNow: s.serverNow, apiReadAt: s.api!.readAt } }
    }
    await show(true)
    assert.equal(calls.length, pausedCalls + 1)

    // falha 500 -> backoff (10s na 1ª falha com USAGE_POLL_MS=5s, não pergunta antes) e mantém valores
    answer = () => ({ status: 500, body: { error: 'erro' } })
    const beforeFail = calls.length
    await waitSec(USAGE_POLL_MS / 1000)
    assert.equal(calls.length, beforeFail + 1)
    assert.match(cardText(), /Sem ligação ao servidor/)
    assert.match(cardText(), /2 de 4 chamadas/)
    await waitSec(9)
    assert.equal(calls.length, beforeFail + 1)
    await waitSec(1)
    assert.equal(calls.length, beforeFail + 2)

    // 401 sessão expirada -> pára em definitivo mesmo mudando visibilidade
    answer = () => ({ status: 401, body: { error: 'Não autenticado' } })
    await waitSec(20)
    const stoppedCalls = calls.length
    assert.match(cardText(), /Sessão terminada/)
    await waitSec(10)
    await show(false)
    await show(true)
    assert.equal(calls.length, stoppedCalls)

    await act(async () => root.unmount())

    /* ---- 2. Sala /admin/office/usage (janela renova ao segundo -> passa a aguardar leitura) ---- */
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
    assert.match(cardText(), /Usadoa aguardar leituraa aguardar nova leitura.*Restantea aguardar leituraa aguardar nova leitura/)
    assert.match(cardText(), /renova em 2s/)
    assert.doesNotMatch(cardText(), /sem registo|desatualizad/i)

    // 2 segundos depois: sem pedido novo, janela renova -> deixa de mostrar 60% como atual e passa a aguardar leitura com nota
    await waitSec(2)
    assert.equal(calls.length, 1)
    assert.doesNotMatch(cardText(), /Usado60%registado/)
    assert.match(cardText(), /Usadoa aguardar leiturajanela já renovou/)
    assert.match(cardText(), /renovou há 0s/)
    assert.match(cardText(), /Última leitura anterior:\s*60% usado/)
    assert.doesNotMatch(cardText(), /sem registo|desatualizad/i)

    // no poll seguinte (5s): apanha novo registo do Muse (semanal) no histórico sem reload
    const freshRec = rec({
      id: 100,
      provider: 'muse',
      period: 'semanal',
      measure: 'restante',
      pct: 80,
      observed_at: new Date(Date.now()).toISOString(),
      resets_at: null,
      source: 'muse: teste sala',
    })
    answer = () => ({ status: 200, body: makeSnap(1, [soonReset, freshRec], true) })
    await waitSec(USAGE_POLL_MS / 1000 - 2)
    assert.equal(calls.length, 2)
    assert.match(cardText(), /Usado20%derivado: 100 − restante/)
    assert.match(cardText(), /Restante80%registado/)
    assert.match(cardText(), /muse: teste sala/)
    assert.doesNotMatch(cardText(), /sem registo|desatualizad/i)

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
