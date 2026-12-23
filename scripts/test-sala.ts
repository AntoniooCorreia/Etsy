/**
 * Testes das regras da Sala da equipa / Office (sem base de dados).
 * npm run test:sala
 */
import assert from 'node:assert/strict'
import {
  agentFromRequest, antonioMayPost, checkAgentPost, checkPresencePost, currentSyncSlot, DEFAULT_SETTINGS, parseMentions, roomSettings,
  hasActiveTask, isSameFreshPresence, postPresence, QUEUE_TASK, shownPresence, SHORT_TASKS, STATE_TTL_MIN, tokenProblem, TOUCH_THROTTLE_MS, touchPresence, agentPostSchema, meetingFor, isMeetingSlot,
  type AgentPost, type PresencePostDeps, type TouchPresenceDeps,
} from '../lib/team'
import { AGENTS, type Agent, type Presence, type State } from '../lib/team-shared'
import { CLAUDE_ART, CLAUDE_PLANTS, CLAUDE_RUGS, CLAUDE_STUDIO, DESKS, GEMINI_ART, GEMINI_FLOOR_LAMP, GEMINI_PLANTS, GEMINI_RUGS, GEMINI_STUDIO, MUSE_PLANTS, MUSE_RUGS, MUSE_STUDIO, ROOMS, pathBetween, roomOf, targetFor, daylight, type BoxZone } from '../app/admin/office/layout-map'
import { placeFor, routeBetween, smoothPath } from '../app/admin/office/3d/places'

let n = 0
let chain: Promise<void> = Promise.resolve()
/** Corre os testes um a seguir ao outro; uma falha termina o processo com erro. */
const t = (name: string, fn: () => void | Promise<void>) => {
  chain = chain.then(async () => {
    await fn()
    n++
    console.log('ok', name)
  })
}

const S = DEFAULT_SETTINGS
// 21/12 é inverno: Lisboa = UTC
const at = (hhmm: string) => new Date(`2026-12-21T${hhmm}:00Z`)
const post = (p: Partial<AgentPost>): AgentPost => ({ canal: 'geral', tipo: 'reporte', texto: 'olá', gatilho: 'sync', ...p })

t('sync dentro da janela', () => {
  assert.equal(currentSyncSlot(at('19:10'), S), '2026-12-21 19:30')
  assert.equal(currentSyncSlot(at('06:00'), S), '2026-12-21 06:30')
  assert.equal(currentSyncSlot(at('13:00'), S), null)
  // verão (UTC+1): 18:30 UTC = 19:30 Lisboa
  assert.equal(currentSyncSlot(new Date('2026-07-01T18:30:00Z'), S), '2026-07-01 19:30')
})

t('agente publica em sync só dentro da janela', () => {
  const ok = checkAgentPost({ agent: 'claude', post: post({}), now: at('19:31'), settings: S, sentLastHour: 0, parent: null })
  assert.deepEqual(ok, { ok: true, sync_slot: '2026-12-21 19:30', meeting: null })
  const no = checkAgentPost({ agent: 'claude', post: post({}), now: at('15:00'), settings: S, sentLastHour: 0, parent: null })
  assert.equal(no.ok, false)
})

t('pausa e agente desligado bloqueiam', () => {
  assert.equal(checkAgentPost({ agent: 'claude', post: post({}), now: at('19:30'), settings: { ...S, paused: true }, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'gemini', post: post({}), now: at('19:30'), settings: { ...S, agents: { ...S.agents, gemini: false } }, sentLastHour: 0, parent: null }).ok, false)
})

t('teto por hora', () => {
  const r = checkAgentPost({ agent: 'claude', post: post({}), now: at('19:30'), settings: S, sentLastHour: S.maxPerHour, parent: null })
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.status, 429)
})

t('só o Muse aprova ou corta (agentes)', () => {
  const p = post({ canal: 'aprovacoes', tipo: 'aprovacao' })
  assert.equal(checkAgentPost({ agent: 'claude', post: p, now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'muse', post: p, now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, true)
})

t('tipo tem de caber no canal; alteração leva antes/depois/porquê', () => {
  assert.equal(checkAgentPost({ agent: 'muse', post: post({ canal: 'geral', tipo: 'aprovacao' }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'claude', post: post({ canal: 'alteracoes', tipo: 'alteracao' }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  // valores vazios, com outros campos ou não-texto: recusado
  for (const detalhes of [{ antes: '', depois: 'b', porque: 'c' }, { antes: 'a', depois: 'b', porque: 'c', extra: 'x' }, { antes: 1, depois: 'b', porque: 'c' }, { antes: 'a'.repeat(501), depois: 'b', porque: 'c' }]) {
    assert.equal(checkAgentPost({ agent: 'claude', post: post({ canal: 'alteracoes', tipo: 'alteracao', detalhes: detalhes as never }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false, JSON.stringify(detalhes).slice(0, 40))
  }
  assert.equal(
    checkAgentPost({ agent: 'claude', post: post({ canal: 'alteracoes', tipo: 'alteracao', detalhes: { antes: 'a', depois: 'b', porque: 'c' } }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok,
    true,
  )
})

t('anti-ciclo: chamado só responde a profundidade 0 que o menciona', () => {
  const id = '6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10'
  const call = post({ gatilho: 'chamado', em_resposta_a: id })
  // fora de horas também pode responder quando chamado
  assert.equal(checkAgentPost({ agent: 'claude', post: call, now: at('15:00'), settings: S, sentLastHour: 0, parent: { author: 'antonio', depth: 0, mentions: ['claude'] } }).ok, true)
  // resposta a uma resposta de agente: recusado
  assert.equal(checkAgentPost({ agent: 'claude', post: call, now: at('15:00'), settings: S, sentLastHour: 0, parent: { author: 'muse', depth: 1, mentions: ['claude'] } }).ok, false)
  // não foi chamado
  assert.equal(checkAgentPost({ agent: 'gemini', post: call, now: at('15:00'), settings: S, sentLastHour: 0, parent: { author: 'antonio', depth: 0, mentions: ['claude'] } }).ok, false)
  // não se chama a si próprio
  assert.equal(checkAgentPost({ agent: 'claude', post: call, now: at('15:00'), settings: S, sentLastHour: 0, parent: { author: 'claude', depth: 0, mentions: ['claude'] } }).ok, false)
  // sem em_resposta_a
  assert.equal(checkAgentPost({ agent: 'claude', post: post({ gatilho: 'chamado' }), now: at('15:00'), settings: S, sentLastHour: 0, parent: null }).ok, false)
})

t('menções', () => {
  assert.deepEqual(parseMentions('@Claude e @gemini, vejam; @António decide. email@muse.pt'), ['claude', 'gemini', 'antonio', 'muse'])
})

t('token por agente, comparado em tempo constante', () => {
  const envs = { TEAM_TOKEN_MUSE: 'm'.repeat(40), TEAM_TOKEN_CLAUDE: 'c'.repeat(40), TEAM_TOKEN_GEMINI: 'short' }
  const req = (h?: string) => new Request('http://x', { headers: h ? { authorization: h } : {} })
  assert.equal(agentFromRequest(req(`Bearer ${'c'.repeat(40)}`), envs), 'claude')
  assert.equal(agentFromRequest(req(`Bearer ${'m'.repeat(40)}`), envs), 'muse')
  assert.equal(agentFromRequest(req('Bearer short'), envs), null) // token curto demais não conta
  assert.equal(agentFromRequest(req('Bearer nada'), envs), null)
  assert.equal(agentFromRequest(req(), envs), null)
})

t('estado: velho ou nunca comunicado = a descansar', () => {
  const now = at('12:00')
  assert.equal(shownPresence('claude', undefined, now).signal, 'descanso')
  const fresh = shownPresence('claude', { agent: 'claude', state: 'a_trabalhar', task: 'kit', ref_type: null, ref_id: null, updated_at: at('11:45').toISOString() }, now)
  assert.equal(fresh.state, 'a_trabalhar')
  // com ou sem tarefa, sem renovação há mais de 30 min expira
  const old = shownPresence('claude', { agent: 'claude', state: 'a_trabalhar', task: null, ref_type: null, ref_id: null, updated_at: at('09:00').toISOString() }, now)
  assert.equal(old.state, 'parado')
  assert.equal(old.signal, 'descanso')
})

for (const agent of AGENTS) {
  const start = at('00:00')
  const after = (min: number) => new Date(start.getTime() + min * 60e3)
  const row = (state: State, task: string | null, updated = start): Presence => ({ agent, state, task, ref_type: null, ref_id: null, updated_at: updated.toISOString() })

  t(`heartbeat 1) ${agent}: com tarefa mas sem renovação há mais de 30 min, descansa no lounge`, () => {
    for (const state of ['a_trabalhar', 'a_rever'] as const) {
      for (const min of [0, STATE_TTL_MIN]) {
        const s = shownPresence(agent, row(state, 'Office 3D'), after(min))
        assert.deepEqual([s.state, s.task, s.signal], [state, 'Office 3D', 'vivo'], `${state} aos ${min} min`)
        assert.notEqual(targetFor(agent, s.state).room, 'lounge')
      }
      for (const min of [STATE_TTL_MIN + 1, 8 * 60, 3 * 24 * 60]) {
        const s = shownPresence(agent, row(state, 'Office 3D'), after(min))
        assert.deepEqual([s.state, s.task, s.signal], ['parado', null, 'descanso'], `${state} aos ${min} min`)
        assert.equal(targetFor(agent, s.state).room, 'lounge')
        assert.equal(s.since, start.toISOString()) // a hora mostrada é a do último sinal real
      }
    }
  })

  t(`heartbeat 2) ${agent}: expira aos 30 min sem renovação e vai para o lounge`, () => {
    for (const [state, task] of [['a_trabalhar', null], ['a_trabalhar', '  '], ['em_reuniao', 'Reunião das 06:30'], ['parado', 'Online na Sala'], ['a_trabalhar', SHORT_TASKS[0]]] as const) {
      // quem não tem tarefa, ou está parado, descansa logo; o trabalho e a reunião valem até aos 30 min
      assert.equal(shownPresence(agent, row(state, task), after(STATE_TTL_MIN)).signal, state === 'parado' || (state === 'a_trabalhar' && !task?.trim()) ? 'descanso' : 'vivo')
      const s = shownPresence(agent, row(state, task), after(STATE_TTL_MIN + 1))
      assert.deepEqual([s.state, s.task, s.signal], ['parado', null, 'descanso'], `${state}/${task}`)
      assert.equal(targetFor(agent, s.state).room, 'lounge')
    }
    // comunicar "parado" termina a tarefa logo, sem esperar pelos 30 min
    assert.equal(shownPresence(agent, row('parado', null, after(200)), after(201)).state, 'parado')
  })

  t(`heartbeat 3) ${agent}: renovar/mudar de tarefa volta a vivo por mais 30 min`, () => {
    const s = shownPresence(agent, row('a_trabalhar', 'Fallback Gemini', after(100)), after(100 + STATE_TTL_MIN))
    assert.deepEqual([s.state, s.task, s.signal], ['a_trabalhar', 'Fallback Gemini', 'vivo'])
    assert.equal(shownPresence(agent, row('a_trabalhar', 'Fallback Gemini', after(100)), after(100 + STATE_TTL_MIN + 1)).signal, 'descanso')
    assert.equal(hasActiveTask({ state: 'a_trabalhar', task: 'Fallback Gemini' }), true)
  })
}

t('touchPresence: atividade renova dentro do TTL e respeita throttle de 5 min por agente', async () => {
  const t0 = at('10:00').getTime()
  const store = new Map<Agent, Presence>([
    ['muse', { agent: 'muse', state: 'a_trabalhar', task: 'Rever PR #47', ref_type: 'pr', ref_id: '47', updated_at: new Date(t0).toISOString(), origin: null, set_by: null, expires_at: null }],
    ['claude', { agent: 'claude', state: 'a_rever', task: 'Testes finais', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString(), origin: null, set_by: null, expires_at: null }],
    ['gemini', { agent: 'gemini', state: 'a_trabalhar', task: 'Estados renovação', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString(), origin: 'antigravity', set_by: 'muse', expires_at: new Date(t0 + STATE_TTL_MIN * 60e3).toISOString() }],
  ])
  const lastChecked = new Map<Agent, number>()
  let reads = 0
  let writes = 0
  let nowMs = t0
  const deps: TouchPresenceDeps = {
    now: () => new Date(nowMs),
    throttleMs: TOUCH_THROTTLE_MS,
    ttlMin: STATE_TTL_MIN,
    lastChecked,
    read: async (agent) => { reads++; return store.get(agent) ?? null },
    update: async (agent, _cur, patch) => {
      writes++
      const next = { ...store.get(agent)!, ...patch }
      store.set(agent, next)
      return next
    },
  }

  // +10 min: dentro do TTL -> renova updated_at
  nowMs = t0 + 10 * 60e3
  const r1 = await touchPresence('muse', deps)
  assert.equal(r1.touched, true)
  assert.equal(store.get('muse')!.updated_at, new Date(nowMs).toISOString())
  assert.deepEqual([reads, writes], [1, 1])
  // agora vale até t0 + 40 min
  assert.equal(shownPresence('muse', store.get('muse'), new Date(t0 + 40 * 60e3)).signal, 'vivo')

  // +12 min (2 min depois da última verificação < 5 min): throttled, 0 leituras/escritas
  nowMs = t0 + 12 * 60e3
  const r2 = await touchPresence('muse', deps)
  assert.deepEqual(r2, { touched: false, reason: 'throttled' })
  assert.deepEqual([reads, writes], [1, 1])

  // throttle é por agente: claude e gemini (com origin antigravity) renovam normalmente aos +12 min
  const rc = await touchPresence('claude', deps)
  assert.equal(rc.touched, true)
  assert.equal(store.get('claude')!.updated_at, new Date(nowMs).toISOString())
  const rg = await touchPresence('gemini', deps)
  assert.equal(rg.touched, true)
  assert.equal(store.get('gemini')!.updated_at, new Date(nowMs).toISOString())
  assert.equal(store.get('gemini')!.expires_at, new Date(nowMs + STATE_TTL_MIN * 60e3).toISOString())
  assert.deepEqual([reads, writes], [3, 3])

  // +15 min (5 min depois da verificação anterior do muse): volta a verificar e renovar
  nowMs = t0 + 15 * 60e3
  const r3 = await touchPresence('muse', deps)
  assert.equal(r3.touched, true)
  assert.equal(store.get('muse')!.updated_at, new Date(nowMs).toISOString())
  assert.deepEqual([reads, writes], [4, 4])
})

t('touchPresence: nunca ressuscita expirado, parado, sem tarefa, reunião nem erro de leitura', async () => {
  const t0 = at('10:00').getTime()
  const cases: { label: string; row: Presence | null; nowMin: number; reason: 'missing' | 'inactive' | 'expired' }[] = [
    { label: 'sem linha', row: null, nowMin: 1, reason: 'missing' },
    { label: 'parado', row: { agent: 'muse', state: 'parado', task: 'Online na Sala', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: 1, reason: 'inactive' },
    { label: 'a_trabalhar sem tarefa', row: { agent: 'claude', state: 'a_trabalhar', task: '   ', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: 1, reason: 'inactive' },
    { label: 'em_reuniao', row: { agent: 'muse', state: 'em_reuniao', task: 'Reunião das 06:30', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: 5, reason: 'inactive' },
    { label: 'tarefa curta', row: { agent: 'gemini', state: 'a_trabalhar', task: SHORT_TASKS[0], ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: 1, reason: 'inactive' },
    { label: 'tarefa de fila', row: { agent: 'gemini', state: 'a_trabalhar', task: `${QUEUE_TASK}Capa`, ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: 1, reason: 'inactive' },
    { label: 'expirado > 30 min', row: { agent: 'muse', state: 'a_trabalhar', task: 'Tarefa antiga', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString() }, nowMin: STATE_TTL_MIN + 1, reason: 'expired' },
    {
      label: 'antigravity expirado por expires_at',
      row: { agent: 'gemini', state: 'a_trabalhar', task: 'Pesquisa', ref_type: null, ref_id: null, updated_at: new Date(t0).toISOString(), origin: 'antigravity', set_by: 'muse', expires_at: new Date(t0 + 10 * 60e3).toISOString() },
      nowMin: 11,
      reason: 'expired',
    },
  ]

  for (const c of cases) {
    let writes = 0
    const res = await touchPresence(c.row?.agent ?? 'muse', {
      now: () => new Date(t0 + c.nowMin * 60e3),
      lastChecked: new Map(),
      read: async () => c.row,
      update: async () => { writes++; return c.row },
    })
    assert.deepEqual(res, { touched: false, reason: c.reason }, c.label)
    assert.equal(writes, 0, `${c.label}: não pode escrever`)
    if (c.row && c.reason === 'expired') {
      assert.equal(shownPresence(c.row.agent, c.row, new Date(t0 + c.nowMin * 60e3)).signal, 'descanso')
    }
  }

  // erro de BD é apanhado e não derruba o pedido
  const errRes = await touchPresence('muse', {
    now: () => new Date(t0),
    lastChecked: new Map(),
    read: async () => { throw new Error('supabase offline') },
    update: async () => null,
  })
  assert.deepEqual(errRes, { touched: false, reason: 'error' })
})

t('POST /api/sala/estado (postPresence): renovação igual sem evento nem teto; mudança real com evento e teto', async () => {
  const t0 = at('10:00').getTime()
  let nowMs = t0
  let row: Presence | null = null
  const events: { agent: Agent; state: State; task: string | null }[] = []
  let renewCalls = 0
  let saveCalls = 0
  let changesReads = 0
  let changesOverride: number | null = null
  let settingsOverride: Partial<typeof DEFAULT_SETTINGS> = {}
  const lastChecked = new Map<Agent, number>()

  const deps: PresencePostDeps = {
    now: () => new Date(nowMs),
    ttlMin: STATE_TTL_MIN,
    lastChecked,
    settings: async () => ({ ...DEFAULT_SETTINGS, ...settingsOverride }),
    changesLastHour: async () => { changesReads++; return changesOverride ?? events.length },
    current: async () => row,
    renew: async (updatedAt) => {
      renewCalls++
      row = { ...row!, updated_at: updatedAt }
      return row
    },
    save: async (next) => {
      saveCalls++
      row = next
      return next
    },
    audit: async (ev) => { events.push(ev) },
  }

  const base = { estado: 'a_trabalhar' as const, tarefa: 'Implementar renovação', referencia: { tipo: 'pr' as const, id: '47' } }

  // 1) Arranque inicial: mudança real -> grava + regista evento + consulta teto
  const r0 = await postPresence('muse', base, deps)
  assert.equal(r0.ok, true)
  assert.equal(r0.ok && r0.mudou, true)
  assert.deepEqual([saveCalls, renewCalls, events.length, changesReads], [1, 0, 1, 1])

  // 2) Renovações iguais dentro do TTL (mesmo no teto de 20/hora): só atualiza updated_at, sem evento e sem esbarrar no teto
  changesOverride = DEFAULT_SETTINGS.maxStatePerHour
  for (let i = 1; i <= 25; i++) {
    nowMs = t0 + i * 20 * 60e3
    assert.equal(isSameFreshPresence(row, base, new Date(nowMs)), true)
    const ri = await postPresence('muse', base, deps)
    assert.equal(ri.ok, true)
    assert.equal(ri.ok && ri.mudou, false)
    assert.equal(row!.updated_at, new Date(nowMs).toISOString())
    assert.equal(shownPresence('muse', row!, new Date(nowMs)).signal, 'vivo')
  }
  assert.deepEqual([saveCalls, renewCalls, events.length, changesReads], [1, 25, 1, 1])

  // 3) Mesmo em renovação igual, kill switch (pausa / agente desligado) continua a bloquear
  settingsOverride = { paused: true }
  const rPaused = await postPresence('muse', base, deps)
  assert.equal(rPaused.ok, false)
  assert.equal(!rPaused.ok && rPaused.status, 423)
  settingsOverride = {}

  // 4) Mudança real no teto por hora é bloqueada com 429
  const rCap = await postPresence('muse', { ...base, tarefa: 'Nova tarefa' }, deps)
  assert.equal(rCap.ok, false)
  assert.equal(!rCap.ok && rCap.status, 429)
  assert.equal(events.length, 1)

  // 5) Mudança real abaixo do teto regista evento (mudar tarefa, referência ou estado)
  changesOverride = null
  nowMs += 5 * 60e3
  const rTask = await postPresence('muse', { ...base, tarefa: 'Rever deploy' }, deps)
  assert.equal(rTask.ok && rTask.mudou, true)
  const rRef = await postPresence('muse', { estado: 'a_trabalhar', tarefa: 'Rever deploy', referencia: { tipo: 'pr', id: '48' } }, deps)
  assert.equal(rRef.ok && rRef.mudou, true)
  const rState = await postPresence('muse', { estado: 'a_rever', tarefa: 'Rever deploy', referencia: { tipo: 'pr', id: '48' } }, deps)
  assert.equal(rState.ok && rState.mudou, true)
  assert.equal(events.length, 4)

  // 6) Mesmo estado+tarefa+referência DEPOIS de expirar (> 30 min) conta como novo arranque (regista evento e respeita teto)
  nowMs += (STATE_TTL_MIN + 1) * 60e3
  assert.equal(isSameFreshPresence(row, { estado: 'a_rever', tarefa: 'Rever deploy', referencia: { tipo: 'pr', id: '48' } }, new Date(nowMs)), false)
  changesOverride = DEFAULT_SETTINGS.maxStatePerHour
  const rExpCap = await postPresence('muse', { estado: 'a_rever', tarefa: 'Rever deploy', referencia: { tipo: 'pr', id: '48' } }, deps)
  assert.equal(!rExpCap.ok && rExpCap.status, 429)
  changesOverride = null
  const rExpOk = await postPresence('muse', { estado: 'a_rever', tarefa: 'Rever deploy', referencia: { tipo: 'pr', id: '48' } }, deps)
  assert.equal(rExpOk.ok && rExpOk.mudou, true)
  assert.equal(events.length, 5)
})

t('caminhos passam pelas portas e pelo corredor', () => {
  const from = targetFor('claude', 'a_trabalhar').pos
  const to = targetFor('claude', 'em_reuniao').pos
  const p = pathBetween(from, to)
  assert.deepEqual(p[0], from)
  assert.deepEqual(p[p.length - 1], to)
  assert.ok(p.some((q) => q.z === 0), 'passa no corredor')
  assert.equal(targetFor('gemini', 'parado').room, 'lounge')
})

t('luz do dia em Lisboa', () => {
  assert.equal(daylight(at('13:00')), 1)
  assert.equal(daylight(at('22:00')), 0)
})

t('1) configuração falha fechada: erro de leitura ou valor inválido = sala pausada', async () => {
  const err = await roomSettings(async () => { throw new Error('rede em baixo') })
  assert.equal(err.paused, true)
  assert.deepEqual(err.agents, { muse: false, claude: false, gemini: false })
  assert.ok(err.readError)
  const r = checkAgentPost({ agent: 'muse', post: post({}), now: at('19:30'), settings: err, sentLastHour: 0, parent: null })
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.status, 503)
  const bad = await roomSettings(async () => ({ paused: 'nao' }))
  assert.equal(bad.paused, true)
  assert.ok(bad.readError)
  // sem configuração guardada = valores por omissão (aberta); pausa guardada é respeitada
  assert.equal((await roomSettings(async () => null)).paused, false)
  assert.equal((await roomSettings(async () => ({ paused: true }))).paused, true)
})

t('2) pausa bloqueia a escrita de estado; 7) teto de mudanças de estado por hora', () => {
  assert.equal(checkPresencePost({ agent: 'claude', settings: S, changesLastHour: 0 }).ok, true)
  const p = checkPresencePost({ agent: 'claude', settings: { ...S, paused: true }, changesLastHour: 0 })
  assert.equal(!p.ok && p.status, 423)
  assert.equal(checkPresencePost({ agent: 'gemini', settings: { ...S, agents: { ...S.agents, gemini: false } }, changesLastHour: 0 }).ok, false)
  const rl = checkPresencePost({ agent: 'claude', settings: S, changesLastHour: S.maxStatePerHour })
  assert.equal(!rl.ok && rl.status, 429)
  assert.equal(checkPresencePost({ agent: 'claude', settings: S, changesLastHour: S.maxStatePerHour - 1 }).ok, true)
})

t('3) o António não publica aprovação nem corte', () => {
  assert.equal(antonioMayPost('aprovacao'), false)
  assert.equal(antonioMayPost('corte'), false)
  assert.equal(antonioMayPost('pergunta'), true)
  assert.equal(antonioMayPost('alteracao'), true)
})

t('5) tokens repetidos entre agentes: ninguém entra', () => {
  const same = 'x'.repeat(40)
  const envs = { TEAM_TOKEN_MUSE: same, TEAM_TOKEN_CLAUDE: same, TEAM_TOKEN_GEMINI: 'g'.repeat(40) }
  assert.ok(tokenProblem(envs))
  const req = (tok: string) => new Request('http://x', { headers: { authorization: `Bearer ${tok}` } })
  assert.equal(agentFromRequest(req(same), envs), null)
  assert.equal(agentFromRequest(req('g'.repeat(40)), envs), null) // fecha para todos até corrigir
  assert.equal(tokenProblem({ TEAM_TOKEN_MUSE: 'm'.repeat(40), TEAM_TOKEN_CLAUDE: 'c'.repeat(40) }), null)
})

t('6) detalhes com tamanho limitado', () => {
  const base = { canal: 'geral', tipo: 'nota', texto: 'x', gatilho: 'sync' }
  assert.equal(agentPostSchema.safeParse({ ...base, detalhes: { a: 'ok' } }).success, true)
  assert.equal(agentPostSchema.safeParse({ ...base, detalhes: { a: 'x'.repeat(501) } }).success, false)
  assert.equal(agentPostSchema.safeParse({ ...base, detalhes: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 'v'])) }).success, false)
  assert.equal(agentPostSchema.safeParse({ ...base, detalhes: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`k${i}`, 'v'.repeat(450)])) }).success, false)
  assert.equal(agentPostSchema.safeParse({ ...base, detalhes: { a: { aninhado: true } } }).success, false)
})

t('reuniões: só às 06:30 e 20:30, no sync, uma vez; resumo só do Muse e com decisões', () => {
  const r = (p: Partial<AgentPost>) => post({ canal: 'reunioes', ...p })
  const ok = checkAgentPost({ agent: 'claude', post: r({}), now: at('06:40'), settings: S, sentLastHour: 0, parent: null })
  assert.deepEqual(ok, { ok: true, sync_slot: '2026-12-21 06:30', meeting: '2026-12-21 06:30' })
  // 07:30 é sync mas não é reunião
  assert.equal(checkAgentPost({ agent: 'claude', post: r({}), now: at('07:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  // nas reuniões não há respostas a chamadas
  assert.equal(checkAgentPost({ agent: 'claude', post: r({ gatilho: 'chamado', em_resposta_a: '6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10' }), now: at('20:30'), settings: S, sentLastHour: 0, parent: { author: 'antonio', depth: 0, mentions: ['claude'] } }).ok, false)
  // resumo: só Muse, com decisões
  assert.equal(checkAgentPost({ agent: 'claude', post: r({ tipo: 'resumo', detalhes: { decisoes: 'x' } }), now: at('20:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'muse', post: r({ tipo: 'resumo' }), now: at('20:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'muse', post: r({ tipo: 'resumo', detalhes: { decisoes: '1) X' } }), now: at('20:45'), settings: S, sentLastHour: 0, parent: null }).ok, true)
  assert.equal(checkAgentPost({ agent: 'muse', post: post({ canal: 'geral', tipo: 'resumo', detalhes: { decisoes: 'x' } }), now: at('20:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(antonioMayPost('resumo'), false)
  assert.equal(meetingFor(at('09:00')), '2026-12-21 06:30')
  assert.equal(meetingFor(at('18:00')), '2026-12-21 20:30')
  assert.equal(isMeetingSlot('2026-12-21 07:30'), false)
})

t('escritório reestruturado do Gemini: zonas dentro da sala, sem colisões e caminho livre desde a porta', () => {
  const g = ROOMS.gemini
  assert.equal(g.sub, 'Ateliê de pesquisa')

  const boxInGemini = (name: string, b: BoxZone) => {
    assert.ok(
      b.x - b.w / 2 >= g.x0 && b.x + b.w / 2 <= g.x1 && b.z - b.d / 2 >= g.z0 && b.z + b.d / 2 <= g.z1,
      `peça fora do escritório do Gemini: ${name}`,
    )
  }
  const boxes: [string, BoxZone][] = [
    ['acousticWall', GEMINI_STUDIO.acousticWall],
    ['deskMain', GEMINI_STUDIO.deskMain],
    ['deskWing', GEMINI_STUDIO.deskWing],
    ['credenza', GEMINI_STUDIO.credenza],
    ['shelves', GEMINI_STUDIO.shelves],
    ['loungeChair', GEMINI_STUDIO.loungeChair],
    ['ottoman', GEMINI_STUDIO.ottoman],
    ['sideTable', GEMINI_STUDIO.sideTable],
    ['entryBench', GEMINI_STUDIO.entryBench],
  ]
  for (const [name, b] of boxes) boxInGemini(name, b)

  const overlaps = (a: BoxZone, b: BoxZone) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2

  // Zonas distintas não se sobrepõem (deskMain e deskWing unem-se em L propositadamente)
  const disjointPairs: [string, BoxZone, string, BoxZone][] = [
    ['deskMain', GEMINI_STUDIO.deskMain, 'credenza', GEMINI_STUDIO.credenza],
    ['deskMain', GEMINI_STUDIO.deskMain, 'loungeChair', GEMINI_STUDIO.loungeChair],
    ['deskMain', GEMINI_STUDIO.deskMain, 'entryBench', GEMINI_STUDIO.entryBench],
    ['deskWing', GEMINI_STUDIO.deskWing, 'entryBench', GEMINI_STUDIO.entryBench],
    ['deskWing', GEMINI_STUDIO.deskWing, 'loungeChair', GEMINI_STUDIO.loungeChair],
    ['credenza', GEMINI_STUDIO.credenza, 'loungeChair', GEMINI_STUDIO.loungeChair],
    ['loungeChair', GEMINI_STUDIO.loungeChair, 'ottoman', GEMINI_STUDIO.ottoman],
    ['loungeChair', GEMINI_STUDIO.loungeChair, 'sideTable', GEMINI_STUDIO.sideTable],
    ['ottoman', GEMINI_STUDIO.ottoman, 'sideTable', GEMINI_STUDIO.sideTable],
  ]
  for (const [na, a, nb, b] of disjointPairs) {
    assert.equal(overlaps(a, b), false, `colisão entre ${na} e ${nb}`)
  }

  // Ergonomia da secretária e caminho reto da porta até à cadeira sem atravessar mobília
  const { seat, screen } = DESKS.gemini
  assert.equal(roomOf(seat), 'gemini')
  assert.equal(roomOf(screen), 'gemini')
  const seatDist = Math.hypot(screen.x - seat.x, screen.z - seat.z)
  assert.ok(seatDist >= 1.5 && seatDist <= 2.1, `distância seat-screen fora do esperado: ${seatDist}`)

  const obstacles: [string, BoxZone][] = [
    ['deskMain', GEMINI_STUDIO.deskMain],
    ['deskWing', GEMINI_STUDIO.deskWing],
    ['credenza', GEMINI_STUDIO.credenza],
    ['loungeChair', GEMINI_STUDIO.loungeChair],
    ['ottoman', GEMINI_STUDIO.ottoman],
    ['sideTable', GEMINI_STUDIO.sideTable],
    ['entryBench', GEMINI_STUDIO.entryBench],
  ]
  for (let i = 0; i <= 20; i++) {
    const tFrac = i / 20
    const px = g.door.x + (seat.x - g.door.x) * tFrac
    const pz = g.door.z + (seat.z - g.door.z) * tFrac
    for (const [name, b] of obstacles) {
      const inside = Math.abs(px - b.x) < b.w / 2 && Math.abs(pz - b.z) < b.d / 2
      assert.equal(inside, false, `caminho da porta para a cadeira atravessa ${name} em (${px.toFixed(2)}, ${pz.toFixed(2)})`)
    }
  }

  // Tapetes em duas zonas sem sobreposição, >= 3 plantas, >= 2 obras e candeeiro de pé
  const gemRugs = GEMINI_RUGS
  assert.equal(gemRugs.length, 2)
  for (const r of gemRugs) boxInGemini(r.id, r)
  assert.equal(overlaps(gemRugs[0], gemRugs[1]), false, 'tapetes do Gemini não devem sobrepor-se')

  const gemPlants = GEMINI_PLANTS
  assert.ok(gemPlants.length >= 3, 'pelo menos 3 plantas no ateliê do Gemini')
  for (const p of gemPlants) assert.equal(roomOf(p), 'gemini', `planta fora da sala: ${p.id}`)

  const gemArts = GEMINI_ART
  assert.ok(gemArts.length >= 2)
  for (const a of gemArts) assert.equal(roomOf(a), 'gemini', `quadro fora da sala: ${a.id}`)

  assert.equal(roomOf(GEMINI_FLOOR_LAMP), 'gemini', 'candeeiro fora da sala')
})

t('3D: o Gemini chega à cadeira nova e sai dela sem atravessar os móveis', () => {
  const s = GEMINI_STUDIO
  const furniture = { deskMain: s.deskMain, deskWing: s.deskWing, credenza: s.credenza, loungeChair: s.loungeChair, ottoman: s.ottoman, sideTable: s.sideTable, entryBench: s.entryBench }
  const desk = placeFor('gemini', 'a_trabalhar')
  for (const other of [placeFor('gemini', 'parado'), placeFor('gemini', 'em_reuniao')]) {
    for (const [from, to] of [[other, desk], [desk, other]]) {
      for (const p of smoothPath(routeBetween(from.stand, from, to)).p) {
        for (const [name, b] of Object.entries(furniture)) {
          // 15 cm de folga para o corpo
          assert.ok(Math.abs(p.x - b.x) > b.w / 2 + 0.15 || Math.abs(p.z - b.z) > b.d / 2 + 0.15, `passa por ${name} em (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`)
        }
      }
    }
  }
})

t('escritório de sonho do Muse: zonas ao centímetro, sem colisões, inventário completo e caminho livre', () => {
  const m = ROOMS.muse
  const s = MUSE_STUDIO
  assert.equal(m.sub, 'Gestão')

  const boxInMuse = (name: string, b: BoxZone) => {
    assert.ok(
      b.x - b.w / 2 >= m.x0 - 1e-6 && b.x + b.w / 2 <= m.x1 + 1e-6 && b.z - b.d / 2 >= m.z0 - 1e-6 && b.z + b.d / 2 <= m.z1 + 1e-6,
      `peça fora do escritório do Muse: ${name}`,
    )
  }
  const boxes: [string, BoxZone][] = [
    ['lisbonWindow', s.lisbonWindow],
    ['chalkboard', s.chalkboard],
    ['acousticWall', s.acousticWall],
    ['deskMain', s.deskMain],
    ['deskWing', s.deskWing],
    ['sofa', s.sofa],
    ['coffeeTable', s.coffeeTable],
    ['coffeeBar', s.coffeeBar],
  ]
  for (const [name, b] of boxes) boxInMuse(name, b)

  const overlaps = (a: BoxZone, b: BoxZone) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2

  // Zonas distintas não se sobrepõem (deskMain e deskWing unem-se em L em x = -5,00)
  const disjointPairs: [string, BoxZone, string, BoxZone][] = [
    ['chalkboard', s.chalkboard, 'acousticWall', s.acousticWall],
    ['chalkboard', s.chalkboard, 'deskMain', s.deskMain],
    ['deskMain', s.deskMain, 'sofa', s.sofa],
    ['deskMain', s.deskMain, 'coffeeTable', s.coffeeTable],
    ['deskMain', s.deskMain, 'coffeeBar', s.coffeeBar],
    ['deskWing', s.deskWing, 'coffeeBar', s.coffeeBar],
    ['deskWing', s.deskWing, 'sofa', s.sofa],
    ['sofa', s.sofa, 'coffeeTable', s.coffeeTable],
    ['sofa', s.sofa, 'lisbonWindow', s.lisbonWindow],
    ['coffeeTable', s.coffeeTable, 'coffeeBar', s.coffeeBar],
  ]
  for (const [na, a, nb, b] of disjointPairs) {
    assert.equal(overlaps(a, b), false, `colisão entre ${na} e ${nb}`)
  }

  // Folgas arquitetónicas ao centímetro: união exata do L, espaço de pernas no sofá, distância ao café e altura do sofá sob o peitoril
  assert.ok(Math.abs((s.deskMain.x + s.deskMain.w / 2) - (s.deskWing.x - s.deskWing.w / 2)) < 1e-6, 'secretária em L deve unir-se em x = -5,00')
  assert.ok(Math.abs((s.deskMain.z - s.deskMain.d / 2) - (s.deskWing.z - s.deskWing.d / 2)) < 1e-6, 'secretária em L deve alinhar atrás em z = -7,00')
  const sofaToTable = (s.coffeeTable.x - s.coffeeTable.w / 2) - (s.sofa.x + s.sofa.w / 2)
  assert.ok(sofaToTable >= 0.45 && sofaToTable <= 0.65, `espaço entre sofá e mesa fora do ideal: ${sofaToTable.toFixed(2)} m`)
  const wingToCoffee = (s.deskWing.z + s.deskWing.d / 2) - (s.coffeeBar.z - s.coffeeBar.d / 2)
  assert.ok(Math.abs(wingToCoffee) >= 0.7, `folga insuficiente entre asa do L e estação de café: ${Math.abs(wingToCoffee).toFixed(2)} m`)

  // 2 monitores ultrawide 21:9 dentro da secretária principal sem sobreposição + MacBook dentro da asa direita
  assert.equal(s.monitors.length, 2, 'Muse deve ter 2 monitores ultrawide')
  const [uwL, uwR] = s.monitors
  for (const mon of s.monitors) {
    assert.ok(mon.w / mon.h >= 2.2, `monitor ${mon.id} deve ter proporção ultrawide`)
    assert.ok(
      mon.x - mon.w / 2 >= s.deskMain.x - s.deskMain.w / 2 && mon.x + mon.w / 2 <= s.deskMain.x + s.deskMain.w / 2,
      `monitor ${mon.id} sai fora da secretária principal`,
    )
    assert.ok(
      mon.z >= s.deskMain.z - s.deskMain.d / 2 && mon.z <= s.deskMain.z + s.deskMain.d / 2,
      `monitor ${mon.id} fora da profundidade da secretária`,
    )
  }
  assert.ok(uwR.x - uwL.x >= (uwL.w + uwR.w) / 2 * Math.cos(uwL.rotY), 'os 2 ultrawides não podem sobrepor-se')
  assert.ok(
    s.macbook.x - s.macbook.w / 2 >= s.deskWing.x - s.deskWing.w / 2 &&
      s.macbook.x + s.macbook.w / 2 <= s.deskWing.x + s.deskWing.w / 2 &&
      s.macbook.z - s.macbook.d / 2 >= s.deskWing.z - s.deskWing.d / 2 &&
      s.macbook.z + s.macbook.d / 2 <= s.deskWing.z + s.deskWing.d / 2,
    'MacBook deve assentar integralmente na asa direita da secretária em L',
  )

  // Janela panorâmica de Lisboa (parede oeste), quadro de giz KPIs (parede norte), tapetes, plantas e luz quente
  assert.ok(s.lisbonWindow.d >= 4.5, 'janela de Lisboa deve ser panorâmica (>= 4,5 m)')
  assert.ok(s.chalkboard.w >= 2.0, 'quadro de giz KPIs deve ser largo e legível (>= 2,0 m)')
  assert.ok(s.sofa.d >= 2.0, 'sofá deve ter dimensão executiva (>= 2,0 m)')
  assert.equal(MUSE_RUGS.length, 2)
  for (const r of MUSE_RUGS) boxInMuse(r.id, r)
  assert.equal(overlaps(MUSE_RUGS[0], MUSE_RUGS[1]), false, 'tapetes do Muse não devem sobrepor-se')
  assert.ok(MUSE_PLANTS.length >= 3, 'pelo menos 3 plantas no gabinete do Muse')
  for (const p of MUSE_PLANTS) assert.equal(roomOf(p), 'muse', `planta fora da sala: ${p.id}`)
  assert.equal(roomOf(s.lamps.floor), 'muse', 'candeeiro de pé fora da sala')
  assert.equal(roomOf(s.lamps.desk), 'muse', 'candeeiro de secretária fora da sala')

  // Ergonomia da secretária e linha reta desimpedida da porta até à cadeira
  const { seat, screen } = DESKS.muse
  assert.equal(roomOf(seat), 'muse')
  assert.equal(roomOf(screen), 'muse')
  const seatDist = Math.hypot(screen.x - seat.x, screen.z - seat.z)
  assert.ok(seatDist >= 1.5 && seatDist <= 2.1, `distância seat-screen do Muse fora do esperado: ${seatDist}`)

  const obstacles: [string, BoxZone][] = [
    ['deskMain', s.deskMain],
    ['deskWing', s.deskWing],
    ['sofa', s.sofa],
    ['coffeeTable', s.coffeeTable],
    ['coffeeBar', s.coffeeBar],
  ]
  for (let i = 0; i <= 20; i++) {
    const f = i / 20
    const px = m.door.x + (seat.x - m.door.x) * f
    const pz = m.door.z + (seat.z - m.door.z) * f
    for (const [name, b] of obstacles) {
      const inside = Math.abs(px - b.x) < b.w / 2 && Math.abs(pz - b.z) < b.d / 2
      assert.equal(inside, false, `caminho da porta para a cadeira do Muse atravessa ${name} em (${px.toFixed(2)}, ${pz.toFixed(2)})`)
    }
  }
})

t('3D: o Muse chega à cadeira preta e sai dela sem atravessar os móveis (>= 15 cm de folga)', () => {
  const s = MUSE_STUDIO
  const furniture = { deskMain: s.deskMain, deskWing: s.deskWing, sofa: s.sofa, coffeeTable: s.coffeeTable, coffeeBar: s.coffeeBar }
  const desk = placeFor('muse', 'a_trabalhar')
  assert.deepEqual([desk.seat.z, desk.scoot!.z, desk.stand.z].map((z) => +z.toFixed(2)), [-5.35, -5.7, -5.83])
  // ergonomia sentado: ancas a 35–50 cm do bordo frontal da secretária (mãos alcançam o teclado)
  const deskFrontZ = s.deskMain.z + s.deskMain.d / 2
  const reach = desk.scoot!.z - deskFrontZ
  assert.ok(reach >= 0.35 && reach <= 0.5, `alcance sentado à secretária do Muse fora do ideal: ${reach.toFixed(2)} m`)
  for (const other of [placeFor('muse', 'parado'), placeFor('muse', 'em_reuniao')]) {
    for (const [from, to] of [[other, desk], [desk, other]]) {
      for (const p of smoothPath(routeBetween(from.stand, from, to)).p) {
        for (const [name, b] of Object.entries(furniture)) {
          assert.ok(
            Math.abs(p.x - b.x) > b.w / 2 + 0.15 || Math.abs(p.z - b.z) > b.d / 2 + 0.15,
            `trajeto do Muse passa demasiado perto de ${name} em (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
          )
        }
      }
    }
  }
})

t('estúdio de produção do Claude: 4 zonas, sem colisões, ergonomia e caminho livre desde a porta', () => {
  const c = ROOMS.claude
  const s = CLAUDE_STUDIO
  assert.equal(c.sub, 'Estúdio de produção')

  const boxInClaude = (name: string, b: BoxZone) => {
    assert.ok(
      b.x - b.w / 2 >= c.x0 - 1e-6 && b.x + b.w / 2 <= c.x1 + 1e-6 && b.z - b.d / 2 >= c.z0 - 1e-6 && b.z + b.d / 2 <= c.z1 + 1e-6,
      `peça fora do estúdio do Claude: ${name}`,
    )
  }
  const boxes: [string, BoxZone][] = [
    ['acousticWall', s.acousticWall],
    ['craftShelf', s.craftShelf],
    ['teaBar', s.teaBar],
    ['deskMain', s.deskMain],
    ['proofTable', s.proofTable],
    ['daybed', s.daybed],
    ['sideTable', s.sideTable],
    ['entryConsole', s.entryConsole],
  ]
  for (const [name, b] of boxes) boxInClaude(name, b)

  const overlaps = (a: BoxZone, b: BoxZone) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      assert.equal(overlaps(boxes[i][1], boxes[j][1]), false, `colisão no estúdio do Claude entre ${boxes[i][0]} e ${boxes[j][0]}`)
    }
  }

  // Espaço confortável entre daybed e mesa lateral
  const daybedToTable = (s.daybed.x - s.daybed.w / 2) - (s.sideTable.x + s.sideTable.w / 2)
  assert.ok(daybedToTable >= 0.42 && daybedToTable <= 0.65, `espaço entre daybed e mesa lateral fora do ideal: ${daybedToTable.toFixed(2)} m`)

  // 2 monitores (principal + vertical) dentro da secretária sem sobreposição
  assert.equal(s.monitors.length, 2, 'Claude deve ter 2 monitores (principal + vertical)')
  const [monMain, monVert] = s.monitors
  assert.ok(monMain.w > monMain.h, 'monitor principal do Claude deve ser horizontal')
  assert.ok(monVert.h > monVert.w, 'monitor secundário do Claude deve ser vertical')
  for (const mon of s.monitors) {
    assert.ok(
      mon.x - mon.w / 2 >= s.deskMain.x - s.deskMain.w / 2 && mon.x + mon.w / 2 <= s.deskMain.x + s.deskMain.w / 2,
      `monitor ${mon.id} sai fora da secretária do Claude`,
    )
    assert.ok(
      mon.z >= s.deskMain.z - s.deskMain.d / 2 && mon.z <= s.deskMain.z + s.deskMain.d / 2,
      `monitor ${mon.id} fora da profundidade da secretária`,
    )
  }
  assert.ok(monVert.x - monMain.x >= (monMain.w + monVert.w) / 2, 'os 2 monitores do Claude não podem sobrepor-se')

  // Tapetes sem sobreposição, >= 3 plantas, >= 2 obras e candeeiros dentro da sala
  assert.equal(CLAUDE_RUGS.length, 2)
  for (const r of CLAUDE_RUGS) boxInClaude(r.id, r)
  assert.equal(overlaps(CLAUDE_RUGS[0], CLAUDE_RUGS[1]), false, 'tapetes do Claude não devem sobrepor-se')
  assert.ok(CLAUDE_PLANTS.length >= 3, 'pelo menos 3 plantas no estúdio do Claude')
  for (const p of CLAUDE_PLANTS) assert.equal(roomOf(p), 'claude', `planta fora da sala: ${p.id}`)
  assert.ok(CLAUDE_ART.length >= 2)
  for (const a of CLAUDE_ART) assert.equal(roomOf(a), 'claude', `obra fora da sala: ${a.id}`)
  assert.equal(roomOf(s.lamps.floor), 'claude', 'candeeiro de pé fora da sala')
  assert.equal(roomOf(s.lamps.desk), 'claude', 'candeeiro de secretária fora da sala')

  // Ergonomia da secretária e linha reta livre desde a porta (0, -1)
  const { seat, screen } = DESKS.claude
  assert.equal(roomOf(seat), 'claude')
  assert.equal(roomOf(screen), 'claude')
  const seatDist = Math.hypot(screen.x - seat.x, screen.z - seat.z)
  assert.ok(seatDist >= 1.5 && seatDist <= 2.1, `distância seat-screen do Claude fora do esperado: ${seatDist}`)

  const obstacles: [string, BoxZone][] = [
    ['craftShelf', s.craftShelf],
    ['teaBar', s.teaBar],
    ['deskMain', s.deskMain],
    ['proofTable', s.proofTable],
    ['daybed', s.daybed],
    ['sideTable', s.sideTable],
    ['entryConsole', s.entryConsole],
  ]
  for (let i = 0; i <= 20; i++) {
    const f = i / 20
    const px = c.door.x + (seat.x - c.door.x) * f
    const pz = c.door.z + (seat.z - c.door.z) * f
    for (const [name, b] of obstacles) {
      const inside = Math.abs(px - b.x) < b.w / 2 && Math.abs(pz - b.z) < b.d / 2
      assert.equal(inside, false, `caminho da porta para a cadeira do Claude atravessa ${name} em (${px.toFixed(2)}, ${pz.toFixed(2)})`)
    }
  }
})

t('3D: o Claude chega à cadeira de estúdio e sai dela sem atravessar os móveis (>= 15 cm de folga)', () => {
  const s = CLAUDE_STUDIO
  const furniture = { craftShelf: s.craftShelf, teaBar: s.teaBar, deskMain: s.deskMain, proofTable: s.proofTable, daybed: s.daybed, sideTable: s.sideTable, entryConsole: s.entryConsole }
  const desk = placeFor('claude', 'a_trabalhar')
  assert.deepEqual([desk.seat.z, desk.scoot!.z, desk.stand.z].map((z) => +z.toFixed(2)), [-5.1, -5.45, -5.58])
  const deskFrontZ = s.deskMain.z + s.deskMain.d / 2
  const reach = desk.scoot!.z - deskFrontZ
  assert.ok(reach >= 0.35 && reach <= 0.5, `alcance sentado à secretária do Claude fora do ideal: ${reach.toFixed(2)} m`)
  for (const other of [placeFor('claude', 'parado'), placeFor('claude', 'em_reuniao')]) {
    for (const [from, to] of [[other, desk], [desk, other]]) {
      for (const p of smoothPath(routeBetween(from.stand, from, to)).p) {
        for (const [name, b] of Object.entries(furniture)) {
          assert.ok(
            Math.abs(p.x - b.x) > b.w / 2 + 0.15 || Math.abs(p.z - b.z) > b.d / 2 + 0.15,
            `trajeto do Claude passa demasiado perto de ${name} em (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
          )
        }
      }
    }
  }
})

chain.then(() => console.log(`${n} testes ok (o ponto 4, um relatório por sync, é garantido pelo Postgres: scripts/test-sala-db.sql)`))
