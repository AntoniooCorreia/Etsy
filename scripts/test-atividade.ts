/** Renovação automática dos estados por atividade (lib/presence-activity.ts). Correr: npm run test:atividade */
import assert from 'node:assert/strict'
import { MAX_AUTO_MIN, RENEW_EVERY_MIN, renewByActivity, type ActivityDeps } from '../lib/presence-activity'
import { AGENTS, DEFAULT_SETTINGS, QUEUE_TASK, SHORT_TASKS, STATE_TTL_MIN, closedSettings, shownPresence, type Agent, type Presence } from '../lib/team'

const T0 = Date.parse('2026-12-23T10:00:00Z')
const at = (min: number) => new Date(T0 + min * 60e3)

/** Sala em memória: um agente que comunicou o estado aos 0 min. */
function room(agent: Agent, patch: Partial<Presence> = {}, settings = { ...DEFAULT_SETTINGS }) {
  let row: Presence = { agent, state: 'a_trabalhar', task: 'Capas', ref_type: null, ref_id: null, updated_at: at(0).toISOString(), ...patch }
  let saves = 0
  const deps = (min: number): ActivityDeps => ({
    now: () => at(min),
    settings: async () => settings,
    current: async () => row,
    reportedSince: async (_a, since) => T0 > since.getTime(),
    save: async (p, now) => { saves++; row = { ...p, updated_at: now.toISOString() } },
  })
  return { ping: (min: number) => renewByActivity(agent, deps(min)), shown: (min: number) => shownPresence(agent, row, at(min)), saves: () => saves }
}

let n = 0
async function t(name: string, fn: () => Promise<void>) {
  await fn()
  n++
  console.log(`ok ${name}`)
}

async function main() {
  for (const a of AGENTS) {
    await t(`${a}: ativo na Sala continua a trabalhar depois dos 30 min, com a mesma tarefa`, async () => {
      const r = room(a)
      assert.equal(await r.ping(20), true)
      assert.deepEqual([r.shown(45).state, r.shown(45).task, r.shown(45).signal], ['a_trabalhar', 'Capas', 'vivo'])
      assert.equal(r.shown(20 + STATE_TTL_MIN + 1).signal, 'descanso') // deixou de usar a Sala
    })
  }
  await t('sem atividade, descansa aos 30 min como antes', async () => {
    assert.equal(room('claude').shown(STATE_TTL_MIN + 1).signal, 'descanso')
  })
  await t('pedidos seguidos não gravam mais do que de 5 em 5 min', async () => {
    const r = room('claude')
    for (let m = 0; m <= 20; m++) await r.ping(m)
    assert.equal(r.saves(), 20 / RENEW_EVERY_MIN)
  })
  await t('quem já está a descansar não acorda só por ler a Sala', async () => {
    const r = room('muse')
    assert.equal(await r.ping(STATE_TTL_MIN + 1), false)
    assert.equal(r.shown(STATE_TTL_MIN + 1).signal, 'descanso')
  })
  await t('uma rotina que lê para sempre não prende o estado: acaba 2 h depois do último comunicado, mais 30 min', async () => {
    const r = room('muse')
    for (let m = 0; m <= 600; m += 5) await r.ping(m)
    assert.equal(r.shown(MAX_AUTO_MIN).signal, 'vivo')
    assert.equal(r.shown(MAX_AUTO_MIN + STATE_TTL_MIN + 1).signal, 'descanso')
  })
  await t('não renova parado, reunião, sem tarefa, tarefas do servidor nem marcações via Antigravity', async () => {
    const cases: Partial<Presence>[] = [
      { state: 'parado' }, { state: 'em_reuniao' }, { task: null }, { task: ' ' }, { task: SHORT_TASKS[0] }, { task: `${QUEUE_TASK}x` },
      { origin: 'antigravity', set_by: 'muse', expires_at: at(30).toISOString() },
    ]
    for (const c of cases) assert.equal(await room('gemini', c).ping(20), false, JSON.stringify(c))
  })
  await t('sala em pausa, fechada ou agente desligado: não grava', async () => {
    for (const s of [{ ...DEFAULT_SETTINGS, paused: true }, closedSettings('teste'), { ...DEFAULT_SETTINGS, agents: { ...DEFAULT_SETTINGS.agents, claude: false } }]) {
      assert.equal(await room('claude', {}, s).ping(20), false)
    }
  })
  console.log(`${n} testes ok`)
}
main().catch((e) => { console.error(e); process.exit(1) })
