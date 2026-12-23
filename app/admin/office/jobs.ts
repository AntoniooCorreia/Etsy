import { AUTHOR_LABEL, CHANNEL_LABEL, QUEUE_TASK, SHORT_TASKS, STATE_LABEL, hasActiveTask, isPresenceRequest, type Agent, type Presence, type PresenceEvent, type ShownPresence, type TeamMessage } from '@/lib/team-shared'
import type { TaskSummary } from '@/lib/gemini-producao'
import { when } from './messages'

/**
 * Trabalhos de cada agente, para o painel que abre ao clicar na frase por cima da pessoa.
 * Função pura: só arruma o que já está registado (estado, mudanças de estado, chamadas e fila do Gemini).
 * Três secções: "A fazer" (em curso), "Por fazer" (à espera) e "Já feito" (fechado).
 * As datas saem já escritas em hora de Lisboa, para o servidor e o browser mostrarem o mesmo.
 */

export const SECTIONS = [
  { id: 'a_fazer', label: 'A fazer', empty: 'Nada em curso.' },
  { id: 'por_fazer', label: 'Por fazer', empty: 'Nada à espera.' },
  { id: 'feito', label: 'Já feito', empty: 'Nada fechado nos últimos 7 dias.' },
] as const
export type Section = (typeof SECTIONS)[number]['id']

export type Job = {
  id: string
  section: Section
  title: string
  /** uma frase: o que é e em que ponto está */
  summary: string
  rows: { label: string; value: string }[]
  /** texto livre (p.ex. a mensagem da chamada); mostrado sempre como texto, nunca como HTML */
  text?: string
  href?: string
}
export type AgentJobs = { items: Job[]; /** fontes que não se conseguiram ler */ failed: string[] }

export type QueueItem = Pick<TaskSummary, 'id' | 'key' | 'type' | 'title' | 'state' | 'reason' | 'added_by' | 'approval_ref' | 'created_at' | 'finished_at' | 'reviewed_at'> & { label: string }

/** Dias de histórico e quantos trabalhos recentes se mostram. */
export const JOBS_DAYS = 7
export const MAX_RECENT = 8
const MAX_BOUTS = 6
/** Uma chamada mais antiga já passou por todos os syncs do dia: sai dos bullets, mas continua na Sala e na contagem da equipa. */
export const CALL_HOURS = 24

/**
 * Ensaios do próprio sistema, que não são trabalho da loja. Reconhecem-se pelo identificador na fila
 * ("primeira-real-…", "teste-…", "ensaio-…") ou pelo início do título ("Teste: …", "Primeira tarefa real…").
 * Só saem dos bullets: a tarefa continua na fila, em Gemini em produção.
 */
export const isTrial = (title: string, key = '') =>
  /^(primeira-real|teste|ensaio)([-._]|$)/.test(key) || /^(primeira tarefa real|tarefa de (teste|ensaio)|\[?(teste|ensaio)\]?\s*:)/i.test(title.trim().replace(QUEUE_TASK, ''))

const short = (s: string, max = 140) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

const isDone = (q: QueueItem) => q.state === 'done' || q.state === 'rejected'

// cópia curta: lib/gemini-spec traz o zod e o exceljs, e este ficheiro vai para o browser
const TYPE_LABEL: Record<QueueItem['type'], string> = { texto: 'Texto', codigo: 'Código', produto: 'Produto completo' }

function queueSummary(q: QueueItem): string {
  const what = `${TYPE_LABEL[q.type]} pedido por ${AUTHOR_LABEL[q.added_by]}`
  const why = q.reason ? `: ${short(q.reason, 100)}` : ''
  switch (q.state) {
    case 'running': return `${what}. O Gemini está a fazê-lo agora.`
    case 'queued': return `${what}. Na fila desde ${when(q.created_at)}; corre quando a produção do Gemini estiver ligada.`
    case 'needs_review': return `${what}. O resultado está pronto e falta o Muse revê-lo.`
    case 'failed': return `${what}. Falhou${why}. Falta decidir se se repete.`
    case 'blocked': return `${what}. Bloqueado${why}.`
    case 'rejected': return `${what}. Rejeitado na revisão${why}.`
    case 'done': return `${what}. Aprovado${q.reviewed_at ? ` a ${when(q.reviewed_at)}` : ''}.`
  }
}

type Bout = { from: string; to: string | null; states: PresenceEvent['state'][]; by: PresenceEvent['set_by'] }

export function buildJobs(i: {
  shown: ShownPresence
  presence: Presence | undefined
  events: PresenceEvent[]
  calls: TeamMessage[]
  queue?: QueueItem[]
  now: Date
}): Job[] {
  const { shown, presence } = i
  const queue = (i.queue ?? []).filter((q) => !isTrial(q.title, q.key))
  const calls = i.calls.filter((m) => !isPresenceRequest(m) && i.now.getTime() - Date.parse(m.created_at) <= CALL_HOURS * 36e5)
  // a tarefa da fila já aparece pela própria fila; as respostas automáticas duram segundos
  const isWork = (task: string) => !isTrial(task) && !task.startsWith(QUEUE_TASK) && !SHORT_TASKS.includes(task.trim())
  const now = shown.signal === 'vivo' && shown.state !== 'parado' && shown.task && isWork(shown.task) ? shown.task : null

  // mudanças de estado seguidas com a mesma tarefa = um período; termina quando o agente comunica outra coisa
  const tasks = new Map<string, Bout[]>()
  let open: { task: string; bout: Bout } | null = null
  for (const e of [...i.events].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const task = hasActiveTask(e) && isWork(e.task!) ? e.task!.trim() : null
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
      section: 'a_fazer',
      title: now,
      summary: `${STATE_LABEL[shown.state]}, desde ${when(bouts.at(-1)?.from ?? shown.since!)}${shown.ref ? `, sobre ${shown.ref}` : ''}.`,
      rows: [
        { label: 'Estado', value: STATE_LABEL[shown.state] },
        ...history(bouts, true),
        ...(shown.since ? [{ label: 'Última atividade', value: when(shown.since) }] : []),
        ...(shown.ref ? [{ label: 'Referência', value: shown.ref }] : []),
        ...marked(presence?.set_by),
        ...(presence?.expires_at ? [{ label: 'Validade', value: `sem renovação, expira ${when(presence.expires_at)}` }] : []),
      ],
    })
  }
  for (const m of calls) {
    jobs.push({
      id: `chamada:${m.id}`,
      section: 'por_fazer',
      title: `Responder a ${AUTHOR_LABEL[m.author]}`,
      summary: `Pediu em ${CHANNEL_LABEL[m.channel]}, ${when(m.created_at)}: «${short(m.body)}»`,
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
    section: isDone(q) ? 'feito' : q.state === 'running' ? 'a_fazer' : 'por_fazer',
    title: q.title,
    summary: queueSummary(q),
    rows: [
      { label: 'Estado', value: q.label },
      { label: 'Pedida', value: when(q.created_at) },
      ...(q.finished_at ? [{ label: 'Terminada', value: when(q.finished_at) }] : []),
      { label: 'Registo', value: q.approval_ref },
      ...(q.reason ? [{ label: 'Motivo', value: q.reason }] : []),
    ],
    href: `/admin/office/gemini?t=${encodeURIComponent(q.id)}`,
  })
  jobs.push(...queue.filter((q) => !isDone(q)).map(queued))

  const recent: { at: string; job: Job }[] = queue.filter(isDone).map((q) => ({ at: q.finished_at ?? q.created_at, job: queued(q) }))
  for (const [task, bouts] of tasks) {
    if (now && task === now.trim()) continue
    const last = bouts[bouts.length - 1]
    const job = (section: Section, summary: string): Job => ({
      id: `tarefa:${task}`,
      section,
      title: task,
      summary,
      rows: [{ label: 'Estado', value: [...new Set(bouts.flatMap((b) => b.states))].map((s) => STATE_LABEL[s]).join(', ') }, ...history(bouts, false), ...marked(last.by)],
    })
    // sem fim registado não se dá por feito: fica à espera de confirmação
    if (last.to) recent.push({ at: last.to, job: job('feito', `Fechado a ${when(last.to)}, depois de começar a ${when(last.from)}.`) })
    else jobs.push(job('por_fazer', `Começou a ${when(last.from)} e parou sem fim registado. Falta confirmar se ficou feito.`))
  }
  recent.sort((a, b) => b.at.localeCompare(a.at))
  return [...jobs, ...recent.slice(0, MAX_RECENT).map((r) => r.job)]
}

export const panelId = 'office-trabalhos'
export const triggerLabel = (agent: Agent, bubble: string) => `${AUTHOR_LABEL[agent]}: ${bubble}. Ver trabalhos`
