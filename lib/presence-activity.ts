import { after } from 'next/server'
import { db } from './db'
import { STATE_TTL_MIN, agentFromRequest, hasActiveTask, listPresence, listPresenceEvents, roomSettings, type Agent, type Presence, type RoomSettings } from './team'

/**
 * Renovação automática dos estados do Office: quem comunicou uma tarefa e continua a usar a Sala
 * (qualquer pedido com o token dele) não passa a descansar aos 30 min.
 * Só prolonga o que o próprio agente disse: nunca cria um estado, nunca muda a tarefa e nunca acorda quem já descansa.
 */

/** Não grava mais do que uma vez por este intervalo, por agente. */
export const RENEW_EVERY_MIN = 5
/** Sem o agente voltar a comunicar o estado, a atividade só o prolonga até aqui (uma rotina que só lê não o deixa preso a trabalhar). */
export const MAX_AUTO_MIN = 120
/** Intervalo mínimo entre verificações na base de dados, por agente e por instância (quota do Supabase). */
const CHECK_EVERY_MS = 60_000

/** Marcações via Antigravity ficam de fora: têm validade própria e só as renova quem as fez. */
export function renewable(p: Presence | undefined, now: Date): p is Presence {
  if (!p || p.origin === 'antigravity' || !hasActiveTask(p)) return false
  const age = now.getTime() - Date.parse(p.updated_at)
  return age >= RENEW_EVERY_MIN * 60e3 && age <= STATE_TTL_MIN * 60e3
}

export type ActivityDeps = {
  now: () => Date
  settings: () => Promise<RoomSettings>
  current: (agent: Agent) => Promise<Presence | undefined>
  /** o agente comunicou o estado depois desta hora? */
  reportedSince: (agent: Agent, since: Date) => Promise<boolean>
  /** só grava se o estado ainda for o que foi lido */
  save: (p: Presence, at: Date) => Promise<void>
}

const realDeps: ActivityDeps = {
  now: () => new Date(),
  settings: () => roomSettings(),
  current: async (agent) => (await listPresence()).find((p) => p.agent === agent),
  reportedSince: async (agent, since) => (await listPresenceEvents(agent, since, 1)).length > 0,
  save: async (p, at) => {
    const { error } = await db().from('team_presence').update({ updated_at: at.toISOString() }).eq('agent', p.agent).eq('updated_at', p.updated_at)
    if (error) throw error
  },
}

/** Devolve true se renovou. Não conta para o teto de mudanças por hora nem entra no registo: nada mudou. */
export async function renewByActivity(agent: Agent, deps: ActivityDeps = realDeps): Promise<boolean> {
  const now = deps.now()
  const cur = await deps.current(agent)
  if (!renewable(cur, now)) return false
  const [s, reported] = await Promise.all([deps.settings(), deps.reportedSince(agent, new Date(now.getTime() - MAX_AUTO_MIN * 60e3))])
  if (s.paused || !s.agents[agent] || !reported) return false
  await deps.save(cur, now)
  return true
}

const checkedAt = new Map<Agent, number>()

/** agentFromRequest para as rotas da Sala: além de identificar o agente, conta o pedido como atividade dele, depois de a resposta seguir. */
export function activeAgent(req: Request): Agent | null {
  const agent = agentFromRequest(req)
  if (agent && Date.now() - (checkedAt.get(agent) ?? 0) >= CHECK_EVERY_MS) {
    checkedAt.set(agent, Date.now())
    after(() => renewByActivity(agent).catch((e) => console.error('office: renovação por atividade falhou', e)))
  }
  return agent
}
