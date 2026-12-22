/**
 * Testes das regras da Sala da equipa / Office (sem base de dados).
 * npm run test:sala
 */
import assert from 'node:assert/strict'
import {
  agentFromRequest, antonioMayPost, checkAgentPost, checkPresencePost, currentSyncSlot, DEFAULT_SETTINGS, parseMentions, roomSettings,
  hasActiveTask, shownPresence, SHORT_TASKS, STATE_TTL_MIN, tokenProblem, agentPostSchema, meetingFor, isMeetingSlot, type AgentPost,
} from '../lib/team'
import { AGENTS, type Presence, type State } from '../lib/team-shared'
import { DESKS, GEMINI_ART, GEMINI_FLOOR_LAMP, GEMINI_PLANTS, GEMINI_RUGS, GEMINI_STUDIO, ROOMS, pathBetween, roomOf, targetFor, daylight, type BoxZone } from '../app/admin/office/layout-map'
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

t('3D: o Gemini chega à cadeira nova e sai dela sem atravessar os móveis; as distâncias do Muse e do Claude não mudam', () => {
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
  for (const a of ['muse', 'claude'] as const) {
    const p = placeFor(a, 'a_trabalhar')
    assert.deepEqual([p.seat.z, p.scoot!.z, p.stand.z].map((z) => +z.toFixed(2)), [-4.3, -4.65, -4.78])
  }
})

chain.then(() => console.log(`${n} testes ok (o ponto 4, um relatório por sync, é garantido pelo Postgres: scripts/test-sala-db.sql)`))
