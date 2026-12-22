/**
 * Testes da sala Usage (sem base de dados nem rede): estados dos números, validação do registo manual e quadro clicável.
 * npm run test:usage
 */
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { AGENTS, shownPresence } from '../lib/team-shared'
import {
  USAGE_PROVIDERS, cellsFor, fromLisbonInput, measureText, parseUsageForm, toLisbonInput, usageBoard, usageCell,
  type UsageBoard, type UsageRecord,
} from '../lib/usage-shared'
import { OfficeScene } from '../app/admin/office/scene'
import type { OfficeData } from '../app/admin/office/types'

let n = 0
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log('ok', name) }

const rec = (o: Partial<UsageRecord>): UsageRecord => ({
  id: 1, provider: 'claude', period: '5h', measure: 'usado', pct: 98, resets_at: '2026-12-22T03:50:00Z', observed_at: '2026-12-22T00:52:00Z',
  source: 'Painel de uso do Claude.ai', note: null, recorded_by: 'muse', created_at: '2026-12-22T04:00:00Z', ...o,
})
/** Os registos dados pelo Muse na ordem de 22/12, como estão na migração. */
const GIVEN = [
  rec({}),
  rec({ period: 'semanal', pct: 71, resets_at: '2026-12-26T06:00:00Z' }),
  rec({ provider: 'antigravity_gemini', period: 'semanal', measure: 'restante', pct: 78, resets_at: '2026-12-25T12:26:00Z', observed_at: '2026-12-22T00:10:00Z', source: 'agy usage' }),
  rec({ provider: 'antigravity_gemini', measure: 'restante', pct: 100, resets_at: '2026-12-22T05:10:00Z', observed_at: '2026-12-22T00:10:00Z', source: 'agy usage' }),
  rec({ provider: 'antigravity_outros', period: 'sem_periodo', measure: 'indefinido', pct: 100, resets_at: null, observed_at: '2026-12-22T00:10:00Z', source: 'agy usage' }),
]
const at = (s: string) => new Date(s)
const NOW = at('2026-12-22T01:00:00Z')

const form = (o: Record<string, string> = {}, now = NOW) => {
  const f: Record<string, string> = { fornecedor: 'claude', periodo: '5h', medida: 'usado', percentagem: '40', visto_em: '2026-12-22T00:50', renova_em: '2026-12-22T03:50', fonte: 'Painel', nota: '', ...o }
  return parseUsageForm((k) => f[k] ?? '', now)
}

async function main() {
  await t('sem registo: nenhum número inventado', () => {
    assert.deepEqual(cellsFor([], 'muse', NOW).map((c) => c.state), ['sem_registo', 'sem_registo', 'sem_registo'])
    const claude = cellsFor(GIVEN, 'claude', NOW)
    assert.equal(claude.find((c) => c.period === 'diario')!.state, 'sem_registo')
    assert.equal(usageCell('5h', rec({ measure: 'anulado', pct: null, resets_at: null }), NOW).state, 'sem_registo')
  })

  await t('manual: o número fica como foi dado e o complemento é derivado', () => {
    const c = usageCell('5h', GIVEN[0], NOW)
    assert.ok(c.state === 'manual')
    assert.deepEqual([measureText(c.record), c.derived, c.used, c.stale], ['98% usado', { label: 'restante', pct: 2 }, 98, null])
    const g = usageCell('semanal', GIVEN[2], NOW)
    assert.ok(g.state === 'manual')
    assert.deepEqual([measureText(g.record), g.derived, g.used], ['78% restante', { label: 'usado', pct: 22 }, 22])
    // a base de dados devolve numeric como número ou texto
    const s = usageCell('5h', rec({ pct: '33.33' as unknown as number }), NOW)
    assert.ok(s.state === 'manual' && s.derived!.pct === 66.67)
  })

  await t('sem período nem sentido indicado: não se deriva nada', () => {
    const [c, ...rest] = cellsFor(GIVEN, 'antigravity_outros', NOW)
    assert.equal(rest.length, 0)
    assert.ok(c.state === 'manual')
    assert.deepEqual([c.period, measureText(c.record), c.derived, c.used], ['sem_periodo', '100%', null, null])
  })

  await t('desatualizado: a janela renovou, ou o registo é velho', () => {
    const stale = (r: UsageRecord, now: string) => { const c = usageCell(r.period, r, at(now)); return c.state === 'manual' ? c.stale : 'x' }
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
    assert.deepEqual(ok.record, { provider: 'claude', period: '5h', measure: 'usado', pct: 40.5, resets_at: '2026-12-22T03:50:00.000Z', observed_at: '2026-12-22T00:50:00.000Z', source: 'Painel', note: 'a b' })
    assert.ok(form({ renova_em: '' }).ok)
    const bad: Record<string, string>[] = [
      { fornecedor: 'outro' }, { periodo: 'mensal' }, { periodo: 'sem_periodo' }, { fornecedor: 'antigravity_outros' }, { medida: 'indefinido' }, { medida: '' },
      { percentagem: '101' }, { percentagem: '-1' }, { percentagem: '' }, { percentagem: '1e1' }, { percentagem: '40.123' }, { percentagem: 'NaN' },
      { fonte: ' ' }, { fonte: 'x'.repeat(201) }, { nota: 'x'.repeat(301) }, { visto_em: '' }, { visto_em: '2026-12-22T02:00' },
      { renova_em: '2026-12-22T00:40' }, { renova_em: '2026-12-22T09:00' }, { renova_em: 'amanhã' },
    ]
    for (const b of bad) assert.equal(form(b).ok, false, JSON.stringify(b))
    const cut = form({ medida: 'anulado', percentagem: '', renova_em: '' })
    assert.ok(cut.ok && cut.record.pct === null)
  })

  const board = usageBoard(GIVEN, { day: 1, dayCap: 4, last5h: 1, last7d: 2, readAt: NOW.toISOString() }, at('2026-12-22T04:00:00Z'))
  await t('quadro: todos os fornecedores, com sem registo e desatualizado', () => {
    assert.deepEqual(board.rows.map((r) => r.key), [...USAGE_PROVIDERS])
    assert.ok(board.rows[0].cells.every((c) => c.empty))
    assert.deepEqual(board.rows[1].cells.map((c) => [c.text, c.stale]), [['98% usado', true], ['sem registo', false], ['71% usado', false]])
  })

  await t('quadro clicável na planta 2D: é um link para a sala, com nome para leitores de ecrã', async () => {
    const { JSDOM } = await import('jsdom')
    const { window } = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/office' })
    Object.assign(globalThis, { window, self: window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
    window.localStorage.setItem('office-view', '2d')
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const same = <T,>(v: T) => ({ muse: v, claude: v, gemini: v })
    const data = (usage: UsageBoard | null): OfficeData => ({
      presence: AGENTS.map((a) => shownPresence(a, undefined, NOW)), jobs: same({ items: [], failed: [] }), tokens: same(true), calls: same(0), enabled: same(true),
      paused: false, kpis: null, usage, now: NOW.toISOString(),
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

  await t('sem sessão a sala não se abre', async () => {
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'chave-de-teste', ADMIN_EMAIL: 'admin@example.com' })
    const { proxy } = await import('../proxy')
    for (const method of ['GET', 'POST']) {
      const r = await proxy(new NextRequest('http://localhost/admin/office/usage', { method }))
      assert.equal(r.status, 307)
      assert.match(r.headers.get('location')!, /\/login/)
    }
  })
  console.log(`${n} testes ok (as regras da base de dados: scripts/test-usage-db.sql)`)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
