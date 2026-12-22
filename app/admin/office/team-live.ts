import { geminiConfigured } from '@/lib/gemini'
import { listTasks } from '@/lib/gemini-producao'
import {
  AGENTS, listPresence, listPresenceEvents, pendingCalls, roomSettings, shownPresence, tokenConfigured,
  type Agent, type Presence, type RoomSettings, type TeamMessage,
} from '@/lib/team'
import { TASK_STATE } from './gemini/parts'
import { JOBS_DAYS, buildJobs } from './jobs'
import type { TeamLive } from './types'

/** Estados e trabalhos da equipa, lidos da mesma maneira pela página do Office e pelo canal em tempo real. */

export const safe = async <T,>(p: Promise<T>, fallback: T): Promise<[T, string | null]> => {
  try {
    return [await p, null]
  } catch (e) {
    return [fallback, e instanceof Error ? e.message : String(e)]
  }
}

/** A leitura curta de cada segundo: só o que cada agente comunicou e a pausa da sala. Sem estados legíveis, falha. */
export async function readStates() {
  const [rows, settings] = await Promise.all([listPresence(), roomSettings()])
  if (settings.readError) throw new Error(settings.readError)
  return { rows, settings }
}

/** Tudo o que as frases e os trabalhos mostram. "states" evita ler outra vez o que o canal acabou de ler. */
export async function readTeam(now: Date, states?: { rows: Presence[]; settings: RoomSettings }) {
  const since = new Date(now.getTime() - JOBS_DAYS * 864e5)
  const [[rows, presErr], settings, [callLists, callsErr], events, [tasks, tasksErr]] = await Promise.all([
    states ? ([states.rows, null] as [Presence[], null]) : safe(listPresence(), []),
    states?.settings ?? roomSettings(),
    safe(Promise.all(AGENTS.map((a) => pendingCalls(a))), AGENTS.map(() => [] as TeamMessage[])),
    Promise.all(AGENTS.map((a) => safe(listPresenceEvents(a, since), []))),
    safe(listTasks(), []),
  ])
  const presence = AGENTS.map((a) => shownPresence(a, rows.find((r) => r.agent === a), now))
  // fila do Gemini: tudo o que está em aberto e o que terminou nos últimos dias
  const queue = tasks
    .map((t) => ({ ...t, label: TASK_STATE[t.state][0] }))
    .filter((t) => (t.state !== 'done' && t.state !== 'rejected') || Date.parse(t.finished_at ?? t.created_at) > since.getTime())
  const team: TeamLive = {
    presence,
    jobs: Object.fromEntries(
      AGENTS.map((a, i) => [a, {
        items: buildJobs({ shown: presence[i], presence: rows.find((r) => r.agent === a), events: events[i][0], calls: callLists[i], queue: a === 'gemini' ? queue : [], now }),
        failed: [presErr && 'o estado atual', events[i][1] && 'o histórico', callsErr && 'as chamadas', a === 'gemini' && tasksErr && 'a fila do Gemini'].filter((x) => typeof x === 'string'),
      }]),
    ) as TeamLive['jobs'],
    // o Gemini fala pela ponte do servidor (GEMINI_API_KEY); não precisa de token próprio
    tokens: Object.fromEntries(AGENTS.map((a) => [a, tokenConfigured(a) || (a === 'gemini' && geminiConfigured())])) as Record<Agent, boolean>,
    calls: Object.fromEntries(AGENTS.map((a, i) => [a, callLists[i].length])) as Record<Agent, number>,
    paused: settings.paused,
    enabled: settings.agents,
    now: now.toISOString(),
  }
  return { team, rows, settings, presErr }
}
