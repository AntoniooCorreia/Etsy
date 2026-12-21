/**
 * Testes das regras da Sala da equipa / Office (sem base de dados).
 * npm run test:sala
 */
import assert from 'node:assert/strict'
import { agentFromRequest, checkAgentPost, currentSyncSlot, DEFAULT_SETTINGS, parseMentions, shownPresence, type AgentPost } from '../lib/team'
import { pathBetween, targetFor, daylight } from '../app/admin/office/layout-map'

let n = 0
const t = (name: string, fn: () => void) => {
  fn()
  n++
  console.log('ok', name)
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
  assert.deepEqual(ok, { ok: true, sync_slot: '2026-12-21 19:30' })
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

t('só o Muse aprova ou corta', () => {
  const p = post({ canal: 'aprovacoes', tipo: 'aprovacao' })
  assert.equal(checkAgentPost({ agent: 'claude', post: p, now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'muse', post: p, now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, true)
})

t('tipo tem de caber no canal; alteração leva antes/depois/porquê', () => {
  assert.equal(checkAgentPost({ agent: 'muse', post: post({ canal: 'geral', tipo: 'aprovacao' }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
  assert.equal(checkAgentPost({ agent: 'claude', post: post({ canal: 'alteracoes', tipo: 'alteracao' }), now: at('19:30'), settings: S, sentLastHour: 0, parent: null }).ok, false)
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

t('estado: sem sinal vira parado, nunca comunicou = nunca', () => {
  const now = at('12:00')
  assert.equal(shownPresence('claude', undefined, now).signal, 'nunca')
  const fresh = shownPresence('claude', { agent: 'claude', state: 'a_trabalhar', task: 'kit', ref_type: null, ref_id: null, updated_at: at('11:00').toISOString() }, now)
  assert.equal(fresh.state, 'a_trabalhar')
  const old = shownPresence('claude', { agent: 'claude', state: 'a_trabalhar', task: 'kit', ref_type: null, ref_id: null, updated_at: at('09:00').toISOString() }, now)
  assert.equal(old.state, 'parado')
  assert.equal(old.signal, 'sem_sinal')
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

console.log(`${n} testes ok`)
