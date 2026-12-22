/**
 * Testes da marcação do Gemini via Antigravity (sem base de dados nem tokens verdadeiros).
 * npm run test:antigravity
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { handleMark, markGemini, markSchema, VALID_MIN, type MarkDeps } from '../lib/antigravity'
import { DEFAULT_SETTINGS, shownPresence, type Presence, type RoomSettings } from '../lib/team'
import { targetFor } from '../app/admin/office/layout-map'

const token = { muse: randomBytes(24).toString('hex'), claude: randomBytes(24).toString('hex'), gemini: randomBytes(24).toString('hex') }
process.env.TEAM_TOKEN_MUSE = token.muse
process.env.TEAM_TOKEN_CLAUDE = token.claude
process.env.TEAM_TOKEN_GEMINI = token.gemini

// tudo o que sai (respostas e logs), para provar que nenhum token aparece
const out: string[] = []
for (const k of ['log', 'error', 'warn', 'info'] as const) {
  const orig = console[k]
  console[k] = (...a: unknown[]) => { out.push(a.map(String).join(' ')); orig(...a) }
}

const TASK = 'Pesquisa de produtos vencedores 23–28/12 (Antigravity)'
const T0 = new Date('2026-12-22T01:00:00Z')
const idle: Presence = { agent: 'gemini', state: 'parado', task: 'Online na Sala', ref_type: null, ref_id: null, updated_at: T0.toISOString(), origin: null, set_by: null, expires_at: null }

function room(over: { settings?: Partial<RoomSettings>; changes?: number; cur?: Presence } = {}) {
  const st = { row: (over.cur ?? idle) as Presence | undefined, events: [] as unknown[], now: T0, writes: 0 }
  const deps: MarkDeps = {
    now: () => st.now,
    settings: async () => ({ ...DEFAULT_SETTINGS, ...over.settings }),
    changesLastHour: async () => over.changes ?? 0,
    current: async () => st.row,
    audit: async (e) => { st.events.push(e) },
    save: async (r) => { st.row = r; st.writes++ },
  }
  const shown = (min = 0) => shownPresence('gemini', st.row, new Date(st.now.getTime() + min * 60e3))
  return { st, deps, shown }
}
const send = async (deps: MarkDeps, body: unknown, bearer?: string) => {
  const r = await handleMark(new Request('http://x', { method: 'POST', headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }), deps)
  const text = await r.text()
  out.push(text)
  return { status: r.status, json: JSON.parse(text) }
}
const start = { agente: 'gemini', origem: 'antigravity', estado: 'a_trabalhar', tarefa: TASK }
const stop = { agente: 'gemini', origem: 'antigravity', estado: 'parado' }

let n = 0
const t = async (name: string, fn: () => Promise<void>) => { await fn(); n++; console.log('ok', name) }

async function main() {
  await t('a) sem autenticação ou com credencial errada: 401, nada gravado', async () => {
    const { st, deps } = room()
    assert.equal((await send(deps, start)).status, 401)
    assert.equal((await send(deps, start, 'errado'.repeat(8))).status, 401)
    assert.deepEqual([st.writes, st.events.length], [0, 0])
  })

  await t('b) Muse e António marcam o Gemini a trabalhar: sai do lounge, com auditoria', async () => {
    const m = room()
    assert.equal((await send(m.deps, start, token.muse)).status, 200)
    const a = room()
    assert.equal((await markGemini('antonio', markSchema.parse(start), a.deps)).ok, true)
    for (const [r, by] of [[m, 'muse'], [a, 'antonio']] as const) {
      const s = r.shown()
      assert.deepEqual([s.state, s.task, s.signal], ['a_trabalhar', TASK, 'vivo'])
      assert.notEqual(targetFor('gemini', s.state).room, 'lounge')
      assert.deepEqual(r.st.events, [{ agent: 'gemini', state: 'a_trabalhar', task: TASK, origin: 'antigravity', set_by: by }])
    }
  })

  await t('c) token de outro agente (Claude, e o do próprio Gemini): 403, nada gravado', async () => {
    const { st, deps } = room()
    assert.equal((await send(deps, start, token.claude)).status, 403)
    assert.equal((await send(deps, start, token.gemini)).status, 403)
    assert.deepEqual([st.writes, st.events.length], [0, 0])
  })

  await t('d) agente, estado, origem ou tarefa inválidos: 400', async () => {
    const { st, deps } = room()
    const bad = [
      { ...start, agente: 'claude' }, { ...start, agente: 'muse' }, { ...start, estado: 'a_dormir' }, { ...start, estado: 'em_reuniao' },
      { ...start, origem: 'outra' }, { ...start, tarefa: 'x'.repeat(201) }, { ...start, tarefa: ' \u0000\u200b ' }, { ...start, tarefa: undefined },
      { ...stop, tarefa: 'x' }, { ...start, extra: 1 }, 'não é json', [], null,
    ]
    for (const b of bad) assert.equal((await send(deps, b, token.muse)).status, 400, JSON.stringify(b))
    assert.equal(st.writes, 0)
    // caracteres invisíveis e quebras de linha saem; o texto certo fica igual
    assert.equal(markSchema.parse({ ...start, tarefa: ' a\u202e\n\tb ' }).tarefa, 'a b')
    assert.equal(markSchema.parse(start).tarefa, TASK)
  })

  await t('e) renovar mantém, sem renovar expira, terminar volta a parado; tudo repetível', async () => {
    const { st, deps, shown } = room({ changes: 0 })
    await send(deps, start, token.muse)
    for (let i = 0; i < 20; i++) { // 10 horas a renovar de 30 em 30 min
      st.now = new Date(st.now.getTime() + 30 * 60e3)
      const r = await send(deps, start, token.muse)
      assert.deepEqual([r.status, r.json.mudou, shown().state], [200, false, 'a_trabalhar'])
    }
    assert.equal(st.events.length, 1) // renovar não é uma mudança
    assert.equal(shown(VALID_MIN.muse).state, 'a_trabalhar')
    assert.deepEqual([shown(VALID_MIN.muse + 1).state, shown(VALID_MIN.muse + 1).signal], ['parado', 'sem_sinal'])
    // tarefa seguinte
    await send(deps, { ...start, tarefa: 'Outra' }, token.muse)
    assert.equal(shown().task, 'Outra')
    // terminar, duas vezes
    assert.equal((await send(deps, stop, token.muse)).json.mudou, true)
    assert.deepEqual([shown().state, shown().task, st.row?.origin], ['parado', null, null])
    assert.equal(targetFor('gemini', shown().state).room, 'lounge')
    assert.equal((await send(deps, stop, token.muse)).json.mudou, false)
    assert.equal(st.events.length, 3)
  })

  await t('terminar não apaga um estado que não foi marcado por esta via', async () => {
    const { st, deps } = room({ cur: { ...idle, state: 'a_trabalhar', task: 'dele' } })
    assert.equal((await send(deps, stop, token.muse)).status, 200)
    assert.deepEqual([st.row?.task, st.writes], ['dele', 0])
  })

  await t('pausa, Gemini desligado e teto por hora respeitados; renovar e terminar passam o teto', async () => {
    assert.equal((await send(room({ settings: { paused: true } }).deps, start, token.muse)).status, 423)
    assert.equal((await send(room({ settings: { agents: { muse: true, claude: true, gemini: false } } }).deps, start, token.muse)).status, 403)
    assert.equal((await send(room({ changes: 20 }).deps, start, token.muse)).status, 429)
    const cur: Presence = { ...idle, state: 'a_trabalhar', task: TASK, origin: 'antigravity', set_by: 'muse', expires_at: T0.toISOString() }
    assert.equal((await send(room({ changes: 20, cur }).deps, start, token.muse)).status, 200)
    assert.equal((await send(room({ changes: 20, cur }).deps, stop, token.muse)).status, 200)
  })

  await t('sem auditoria não há marcação, e o erro não revela pormenores', async () => {
    const { st, deps } = room()
    const r = await send({ ...deps, audit: async () => { throw new Error(`falhou ${token.muse}`) } }, start, token.muse)
    assert.deepEqual([r.status, st.writes], [500, 0])
  })

  await t('f) nenhum token nas respostas nem nos logs', async () => {
    for (const v of Object.values(token)) assert.ok(!out.join('\n').includes(v))
  })
  console.log(`${n} testes ok (as regras da base de dados: scripts/test-antigravity-db.sql)`)
}
main().catch((e) => { console.error(e); process.exit(1) })
