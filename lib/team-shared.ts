/**
 * Sala da equipa / Office: constantes, tipos e funções puras partilhadas entre servidor e browser.
 * Sem importações de servidor (nada de node:crypto nem Supabase), para poder entrar no código do cliente.
 */

export const CHANNELS = ['geral', 'aprovacoes', 'alteracoes', 'reunioes'] as const
export const AGENTS = ['muse', 'claude', 'gemini'] as const
export const AUTHORS = ['antonio', ...AGENTS] as const
export const KINDS = ['reporte', 'aprovacao', 'corte', 'alteracao', 'pergunta', 'nota', 'resumo'] as const
export const REF_TYPES = ['produto', 'tarefa', 'anuncio', 'plano', 'pr', 'outro'] as const

export type Channel = (typeof CHANNELS)[number]
export type Agent = (typeof AGENTS)[number]
export type Author = (typeof AUTHORS)[number]
export type Kind = (typeof KINDS)[number]

export const CHANNEL_LABEL: Record<Channel, string> = {
  geral: 'Geral',
  aprovacoes: 'Aprovações',
  alteracoes: 'Alterações ao painel',
  reunioes: 'Reuniões',
}
export const AUTHOR_LABEL: Record<Author, string> = { antonio: 'António', muse: 'Muse', claude: 'Claude', gemini: 'Gemini' }
export const KIND_LABEL: Record<Kind, string> = {
  reporte: 'Reporte',
  aprovacao: 'Aprovação',
  corte: 'Corte',
  alteracao: 'Alteração',
  pergunta: 'Pergunta',
  nota: 'Nota',
  resumo: 'Resumo e decisões',
}

/** Decisões: só o Muse as publica (nem o António pelo painel, nem outro agente). */
export const DECISION_KINDS: readonly Kind[] = ['aprovacao', 'corte']
/** Tipos que só o Muse publica: decisões e o resumo de cada reunião. */
export const MUSE_ONLY_KINDS: readonly Kind[] = [...DECISION_KINDS, 'resumo']
/** O que o António pode publicar pelo painel: tudo menos o que é só do Muse. */
export const ANTONIO_KINDS: readonly Kind[] = KINDS.filter((k) => !MUSE_ONLY_KINDS.includes(k))
export const antonioMayPost = (k: Kind) => ANTONIO_KINDS.includes(k)

/** Que tipos cabem em cada canal. */
export const KINDS_BY_CHANNEL: Record<Channel, readonly Kind[]> = {
  geral: ['reporte', 'pergunta', 'nota'],
  aprovacoes: ['aprovacao', 'corte', 'pergunta', 'reporte'],
  alteracoes: ['alteracao', 'pergunta'],
  reunioes: ['reporte', 'pergunta', 'nota', 'resumo'],
}

/**
 * Reuniões diárias = dois dos syncs já existentes (acordo de 21/12, ordem do António 21/12 23:02).
 * Cada reunião é identificada por "AAAA-MM-DD HH:MM" (hora de Lisboa), igual ao sync_slot.
 */
export const MEETING_TIMES = ['06:30', '20:30'] as const
export const MEETING_LABEL: Record<(typeof MEETING_TIMES)[number], string> = {
  '06:30': 'Abertura do dia',
  '20:30': 'Checkpoint e fecho',
}
export const MEETING_RE = /^\d{4}-\d{2}-\d{2} (06:30|20:30)$/
export const isMeetingSlot = (slot: string | null | undefined) => !!slot && MEETING_RE.test(slot)
export const meetingLabel = (slot: string) => MEETING_LABEL[slot.slice(11) as (typeof MEETING_TIMES)[number]] ?? 'Reunião'

export type TeamMessage = {
  id: string
  channel: Channel
  author: Author
  kind: Kind
  body: string
  mentions: Author[]
  ref_type: (typeof REF_TYPES)[number] | null
  ref_id: string | null
  details: Record<string, unknown> | null
  /** "automatico" = estado da fila do Gemini, escrito pelo servidor (lib/gemini-producao.ts) */
  trigger: 'humano' | 'sync' | 'chamado' | 'automatico'
  sync_slot: string | null
  /** reunião a que a mensagem pertence ("AAAA-MM-DD 06:30" ou "… 20:30"); só no canal reunioes */
  meeting: string | null
  reply_to: string | null
  depth: number
  client_id: string | null
  created_at: string
}

/* ---------------- chamadas (menções) por atender ---------------- */

/** Pedido só para dizer "estou cá" ("@gemini marca presença na Sala."). Não é trabalho. */
export const isPresenceRequest = (m: Pick<TeamMessage, 'body'>) =>
  /^marcar? presença( na sala)?[.!]*$/i.test(m.body.replace(/@\w+/g, '').trim())

/**
 * Das chamadas a um agente, as que continuam por atender. Um pedido de presença fica também atendido quando
 * o agente responde a uma chamada mais recente: repetir o pedido não deixa o antigo pendurado.
 */
export function openCalls(calls: TeamMessage[], answered: ReadonlySet<string>) {
  const lastAnswered = Math.max(-Infinity, ...calls.filter((c) => answered.has(c.id)).map((c) => Date.parse(c.created_at)))
  return calls.filter((c) => !answered.has(c.id) && !(isPresenceRequest(c) && Date.parse(c.created_at) < lastAnswered))
}

/* ---------------- estado de cada agente (Office) ---------------- */

export const STATES = ['a_trabalhar', 'a_rever', 'em_reuniao', 'parado'] as const
export type State = (typeof STATES)[number]
export const STATE_LABEL: Record<State, string> = { a_trabalhar: 'A trabalhar', a_rever: 'A rever / publicar', em_reuniao: 'Em reunião', parado: 'Parado' }

/** Um estado de trabalho comunicado há mais do que isto sem renovação deixa de contar: o agente aparece a descansar. Quem trabalha renova o estado no início, durante e no fim da tarefa. */
export const STATE_TTL_MIN = 30

/** Estados de trabalho com tarefa escrita (hasActiveTask serve para os trabalhos/quadro, não para manter o sinal vivo). */
const WORK_STATES: readonly State[] = ['a_trabalhar', 'a_rever']

/**
 * Tarefas de segundos escritas pela ponte do servidor (lib/gemini.ts), que as fecha logo a seguir.
 * Continuam a expirar: se o servidor cair a meio, o avatar não fica a trabalhar para sempre.
 */
export const SHORT_TASKS: readonly string[] = ['A responder à chamada']
/** O mesmo para a fila "Gemini assume produção" (lib/gemini-producao.ts): minutos por tarefa, com o título a seguir. */
export const QUEUE_TASK = 'Produção automática: '

/** Há trabalho pendente? Só conta o que o próprio agente comunicou: estado de trabalho e tarefa escrita. */
export const hasActiveTask = (p: Pick<Presence, 'state' | 'task'>) =>
  WORK_STATES.includes(p.state) && !!p.task?.trim() && !SHORT_TASKS.includes(p.task.trim()) && !p.task.startsWith(QUEUE_TASK)

export type Presence = {
  agent: Agent
  state: State
  task: string | null
  ref_type: (typeof REF_TYPES)[number] | null
  ref_id: string | null
  updated_at: string
  /** Preenchidos só quando o Gemini trabalha via Antigravity e foi marcado pelo Muse ou pelo António (lib/antigravity.ts). */
  origin?: 'antigravity' | null
  set_by?: 'muse' | 'antonio' | null
  /** hora a que a marcação deixa de valer se ninguém a renovar */
  expires_at?: string | null
}

/** Uma mudança de estado registada (shop.team_presence_events). */
export type PresenceEvent = Pick<Presence, 'agent' | 'state' | 'task' | 'set_by'> & { id: number; at: string }

/** Marcação via Antigravity ainda dentro da validade. */
export const externalActive = (p: Pick<Presence, 'origin' | 'expires_at'>, now: Date) =>
  p.origin === 'antigravity' && !!p.expires_at && now.getTime() <= new Date(p.expires_at).getTime()

/** Presença ainda dentro do TTL (e da validade externa, quando existir). */
export const isPresenceFresh = (p: Pick<Presence, 'updated_at' | 'expires_at'>, now: Date, ttlMin = STATE_TTL_MIN) => {
  const ageMs = now.getTime() - new Date(p.updated_at).getTime()
  return ageMs <= ttlMin * 60e3 && (!p.expires_at || now.getTime() <= new Date(p.expires_at).getTime())
}

/** O que o Office mostra: o trabalho comunicado, ou o agente a descansar (parado, sem tarefa, nunca falou, ou sem renovação há mais de STATE_TTL_MIN). */
export type ShownPresence = {
  agent: Agent
  state: State
  task: string | null
  ref: string | null
  /** 'vivo' = a trabalhar, a rever ou em reunião, renovado há menos de STATE_TTL_MIN; 'descanso' = todos os outros casos */
  signal: 'vivo' | 'descanso'
  /** última vez que o agente comunicou (não muda enquanto a tarefa ativa mantém o estado) */
  since: string | null
}

export function shownPresence(agent: Agent, p: Presence | undefined, now: Date, ttlMin = STATE_TTL_MIN): ShownPresence {
  if (!p) return { agent, state: 'parado', task: null, ref: null, signal: 'descanso', since: null }
  const fresh = isPresenceFresh(p, now, ttlMin)
  const working = fresh && p.state !== 'parado' && !(WORK_STATES.includes(p.state) && !p.task?.trim())
  return {
    agent,
    state: working ? p.state : 'parado',
    task: fresh ? p.task : null,
    ref: fresh && p.ref_type ? `${p.ref_type} ${p.ref_id}` : null,
    signal: working ? 'vivo' : 'descanso',
    since: p.updated_at,
  }
}

