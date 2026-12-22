import { AUTHOR_LABEL, CHANNEL_LABEL, STATE_LABEL, hasActiveTask, type Agent, type Presence, type PresenceEvent, type ShownPresence, type TeamMessage } from '@/lib/team-shared'
import { when } from './messages'

/**
 * Trabalhos de cada agente, para o painel que abre ao clicar na frase por cima da pessoa.
 * Função pura: só arruma o que já está registado (estado, mudanças de estado, chamadas e fila do Gemini).
 * As datas saem já escritas em hora de Lisboa, para o servidor e o browser mostrarem o mesmo.
 */

export type Job = {
  id: string
  kind: 'agora' | 'chamada' | 'fila' | 'recente'
  title: string
  status: string
  rows: { label: string; value: string }[]
  /** texto livre (p.ex. a mensagem da chamada); mostrado sempre como texto, nunca como HTML */
  text?: string
  href?: string
}
export type AgentJobs = { items: Job[]; /** fontes que não se conseguiram ler */ failed: string[] }

export type QueueItem = { id: string; title: string; label: string; open: boolean; reason: string | null; approval_ref: string; created_at: string; finished_at: string | null }

/** Dias de histórico e quantos trabalhos recentes se mostram. */
export const JOBS_DAYS = 7
export const MAX_RECENT = 8
const MAX_BOUTS = 6

type Bout = { from: string; to: string | null; states: PresenceEvent['state'][]; by: PresenceEvent['set_by'] }

export function buildJobs(i: {
  shown: ShownPresence
  presence: Presence | undefined
  events: PresenceEvent[]
  calls: TeamMessage[]
  queue?: QueueItem[]
}): Job[] {
  const { shown, presence, calls, queue = [] } = i
  const now = shown.signal === 'vivo' && shown.state !== 'parado' && shown.task ? shown.task : null

  // mudanças de estado seguidas com a mesma tarefa = um período; termina quando o agente comunica outra coisa
  const tasks = new Map<string, Bout[]>()
  let open: { task: string; bout: Bout } | null = null
  for (const e of [...i.events].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const task = hasActiveTask(e) ? e.task!.trim() : null
    if (open && open.task === task) {
      if (!open.bout.states.includes(e.state)) open.bout.states.push(e.state)
      open.bout.by = e.set_by ?? open.bout.by
      continue
    }
    if (open) open.bout.to = e.at
    open = null
    if (!task) continue
    const bout: Bout = { from: e.at, to: null, states: [e.state], by: e.set_by }
    tasks.set(task, [...(tasks.get(task) ?? []), bout])
    open = { task, bout }
  }

  const history = (bouts: Bout[], current: boolean) =>
    bouts.length
      ? [{
          label: bouts.length > 1 ? 'Períodos' : 'Quando',
          value:
            [...bouts].reverse().slice(0, MAX_BOUTS)
              .map((b, n) => `${when(b.from)} até ${b.to ? when(b.to) : current && n === 0 ? 'agora' : 'sem fim registado'}`)
              .join('\n') + (bouts.length > MAX_BOUTS ? `\ne mais ${bouts.length - MAX_BOUTS}` : ''),
        }]
      : []
  const marked = (by: Presence['set_by']) => (by ? [{ label: 'Origem', value: `Antigravity, marcado por ${AUTHOR_LABEL[by]}` }] : [])

  const jobs: Job[] = []
  if (now) {
    const bouts = tasks.get(now.trim()) ?? []
    jobs.push({
      id: `tarefa:${now.trim()}`,
      kind: 'agora',
      title: now,
      status: STATE_LABEL[shown.state],
      rows: [
        { label: 'Estado', value: STATE_LABEL[shown.state] },
        ...history(bouts, true),
        ...(shown.since ? [{ label: 'Comunicado', value: when(shown.since) }] : []),
        ...(shown.ref ? [{ label: 'Referência', value: shown.ref }] : []),
        ...marked(presence?.set_by),
        ...(presence?.expires_at ? [{ label: 'Validade', value: `sem renovação, expira ${when(presence.expires_at)}` }] : []),
      ],
    })
  }
  for (const m of calls) {
    jobs.push({
      id: `chamada:${m.id}`,
      kind: 'chamada',
      title: `Chamada de ${AUTHOR_LABEL[m.author]}`,
      status: 'Por atender',
      rows: [
        { label: 'Quando', value: when(m.created_at) },
        { label: 'Canal', value: CHANNEL_LABEL[m.channel] },
        ...(m.ref_type ? [{ label: 'Referência', value: `${m.ref_type} ${m.ref_id}` }] : []),
      ],
      text: m.body,
    })
  }
  const queued = (q: QueueItem): Job => ({
    id: `fila:${q.id}`,
    kind: q.open ? 'fila' : 'recente',
    title: q.title,
    status: q.label,
    rows: [
      { label: 'Pedida', value: when(q.created_at) },
      ...(q.finished_at ? [{ label: 'Terminada', value: when(q.finished_at) }] : []),
      { label: 'Registo', value: q.approval_ref },
      ...(q.reason ? [{ label: 'Motivo', value: q.reason }] : []),
    ],
    href: `/admin/office/gemini?t=${encodeURIComponent(q.id)}`,
  })
  jobs.push(...queue.filter((q) => q.open).map(queued))

  const recent: { at: string; job: Job }[] = queue.filter((q) => !q.open).map((q) => ({ at: q.finished_at ?? q.created_at, job: queued(q) }))
  for (const [task, bouts] of tasks) {
    if (now && task === now.trim()) continue
    const last = bouts[bouts.length - 1]
    recent.push({
      at: last.from,
      job: {
        id: `tarefa:${task}`,
        kind: 'recente',
        title: task,
        status: last.to ? 'Anterior' : 'Sem fim registado',
        rows: [{ label: 'Estado', value: [...new Set(bouts.flatMap((b) => b.states))].map((s) => STATE_LABEL[s]).join(', ') }, ...history(bouts, false), ...marked(last.by)],
      },
    })
  }
  recent.sort((a, b) => b.at.localeCompare(a.at))
  return [...jobs, ...recent.slice(0, MAX_RECENT).map((r) => r.job)]
}

export const panelId = 'office-trabalhos'
export const triggerLabel = (agent: Agent, bubble: string) => `${AUTHOR_LABEL[agent]}: ${bubble}. Ver trabalhos`
