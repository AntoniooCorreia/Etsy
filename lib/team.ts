import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { db, getSetting, setSetting } from './db'
import {
  AGENTS, CHANNELS, DECISION_KINDS, KINDS, isMeetingSlot, KINDS_BY_CHANNEL, REF_TYPES, STATES, STATE_TTL_MIN,
  externalActive, hasActiveTask, isPresenceFresh, openCalls, type Agent, type Author, type Channel, type Kind, type Presence, type PresenceEvent, type TeamMessage,
} from './team-shared'

/**
 * Sala da equipa: canal entre António, Muse, Claude e Gemini.
 * O chat é o canal; o registo do Muse continua a ser a fonte de verdade das aprovações.
 * Regras repetidas na base de dados (migração 20261221_team_room.sql).
 */

export * from './team-shared'

/* ---------------- configuração (shop.settings, chave "team_room") ---------------- */

export type RoomSettings = {
  /** true = nenhum agente publica nem muda de estado (o António continua a poder escrever). */
  paused: boolean
  /** Agentes que podem publicar; um agente sem token também fica de fora. */
  agents: Record<Agent, boolean>
  /** Horas dos syncs (Lisboa), regra 4 do acordo de 21/12. */
  syncTimes: string[]
  /** Minutos antes/depois de cada sync em que um reporte "sync" é aceite. */
  syncWindowMin: number
  /** Teto de mensagens por agente numa hora (rede de segurança contra ciclos). */
  maxPerHour: number
  /** Teto de mudanças de estado por agente numa hora. */
  maxStatePerHour: number
  /** Preenchido quando a configuração não pôde ser lida: a sala fica fechada (pausada). */
  readError?: string
}

export const DEFAULT_SETTINGS: RoomSettings = {
  paused: false,
  agents: { muse: true, claude: true, gemini: true },
  syncTimes: ['06:30', '07:30', '19:30', '20:30'],
  syncWindowMin: 30,
  maxPerHour: 12,
  maxStatePerHour: 20,
}

/** O que pode estar guardado em shop.settings "team_room". Qualquer outra forma = configuração inválida. */
const storedSettingsSchema = z
  .object({
    paused: z.boolean(),
    agents: z.object({ muse: z.boolean(), claude: z.boolean(), gemini: z.boolean() }).partial(),
    syncTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(8),
    syncWindowMin: z.number().int().min(5).max(60),
    maxPerHour: z.number().int().min(1).max(60),
    maxStatePerHour: z.number().int().min(1).max(120),
  })
  .partial()

/** Sala fechada: usada sempre que a configuração não se consegue ler ou não é válida. */
export function closedSettings(why: string): RoomSettings {
  return { ...DEFAULT_SETTINGS, paused: true, agents: { muse: false, claude: false, gemini: false }, readError: why }
}

/**
 * Configuração da sala. Falha FECHADA: se a leitura der erro ou o valor guardado for inválido,
 * a sala fica em pausa e todos os agentes desligados (o kill switch nunca é ignorado).
 * "load" só existe para os testes.
 */
export async function roomSettings(load: () => Promise<unknown> = () => getSetting<unknown>('team_room')): Promise<RoomSettings> {
  let raw: unknown
  try {
    raw = await load()
  } catch (e) {
    console.error('team_room: leitura falhou, sala fechada', e)
    return closedSettings(`não consegui ler a configuração da sala: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (raw === null || raw === undefined) return { ...DEFAULT_SETTINGS }
  const parsed = storedSettingsSchema.safeParse(raw)
  if (!parsed.success) return closedSettings('a configuração guardada da sala é inválida')
  const s = parsed.data
  return { ...DEFAULT_SETTINGS, ...s, agents: { ...DEFAULT_SETTINGS.agents, ...(s.agents ?? {}) } }
}

/** Grava a configuração. Se a atual não se consegue ler, não grava nada (não inventa uma configuração). */
export async function saveRoomSettings(patch: Partial<Omit<RoomSettings, 'readError'>>) {
  const cur = await roomSettings()
  if (cur.readError) throw new Error(cur.readError)
  const { readError: _ignored, ...base } = cur
  await setSetting('team_room', { ...base, ...patch, agents: { ...base.agents, ...(patch.agents ?? {}) } })
}

/* ---------------- autenticação dos agentes ---------------- */

/** Variável de ambiente com o token de cada agente. Nunca no código, nunca no chat. */
export const TOKEN_ENV: Record<Agent, string> = {
  muse: 'TEAM_TOKEN_MUSE',
  claude: 'TEAM_TOKEN_CLAUDE',
  gemini: 'TEAM_TOKEN_GEMINI',
}

const MIN_TOKEN_LEN = 32
const digest = (s: string) => createHash('sha256').update(s).digest()

/**
 * Problema na configuração dos tokens, ou null. Dois agentes com o mesmo token = ninguém entra
 * (não dá para saber quem está a falar).
 */
export function tokenProblem(envs: Record<string, string | undefined> = process.env): string | null {
  const set = AGENTS.filter((a) => tokenConfigured(a, envs))
  for (let i = 0; i < set.length; i++) {
    for (let j = i + 1; j < set.length; j++) {
      if (envs[TOKEN_ENV[set[i]]] === envs[TOKEN_ENV[set[j]]]) return `${TOKEN_ENV[set[i]]} e ${TOKEN_ENV[set[j]]} têm o mesmo token`
    }
  }
  return null
}

/** Diz que agente é dono do token "Authorization: Bearer …", ou null. Comparação em tempo constante. */
export function agentFromRequest(req: Request, envs: Record<string, string | undefined> = process.env): Agent | null {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(\S+)$/.exec(h)
  if (!m) return null
  const problem = tokenProblem(envs)
  if (problem) {
    console.error(`sala: tokens recusados (${problem})`)
    return null
  }
  const given = digest(m[1])
  let found: Agent | null = null
  for (const a of AGENTS) {
    const secret = envs[TOKEN_ENV[a]]
    if (!secret || secret.length < MIN_TOKEN_LEN) continue
    // percorre sempre todos os agentes, para o tempo não revelar qual coincidiu
    if (timingSafeEqual(given, digest(secret))) found = a
  }
  return found
}

export function tokenConfigured(a: Agent, envs: Record<string, string | undefined> = process.env) {
  const v = envs[TOKEN_ENV[a]]
  return !!v && v.length >= MIN_TOKEN_LEN
}

/* ---------------- hora de Lisboa e janelas de sync ---------------- */

export function lisbonParts(d: Date) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00'
  return { date: `${g('year')}-${g('month')}-${g('day')}`, minutes: Number(g('hour')) * 60 + Number(g('minute')) }
}

/**
 * Devolve o sync em curso ("2026-12-21 19:30") se agora estiver dentro da janela, senão null.
 * Janelas que passam a meia-noite não existem com as horas atuais; se alguém as configurar,
 * conta só a parte do próprio dia.
 */
export function currentSyncSlot(now: Date, s: Pick<RoomSettings, 'syncTimes' | 'syncWindowMin'>): string | null {
  const { date, minutes } = lisbonParts(now)
  for (const t of s.syncTimes) {
    const [h, m] = t.split(':').map(Number)
    const at = h * 60 + m
    if (Math.abs(minutes - at) <= s.syncWindowMin) return `${date} ${t}`
  }
  return null
}

/* ---------------- mensagens: validação ---------------- */

const MENTION_RE = /@(antonio|antónio|muse|claude|gemini)\b/gi

export function parseMentions(body: string): Author[] {
  const out = new Set<Author>()
  for (const m of body.matchAll(MENTION_RE)) {
    const n = m[1].toLowerCase().replace('ó', 'o') as Author
    out.add(n)
  }
  return [...out]
}

/** Detalhes de uma mensagem: objeto pequeno e plano (até 10 campos, 2000 caracteres no total). */
export const DETAILS_MAX_CHARS = 2000
export const detailsSchema = z
  .record(z.string().min(1).max(40), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
  .refine((d) => Object.keys(d).length <= 10, 'detalhes: no máximo 10 campos')
  .refine((d) => JSON.stringify(d).length <= DETAILS_MAX_CHARS, `detalhes: no máximo ${DETAILS_MAX_CHARS} caracteres`)

/** Uma alteração ao painel leva exatamente antes, depois e porquê, cada um com texto (1 a 500 caracteres). */
const changeText = z.string().trim().min(1).max(500)
export const changeDetailsSchema = z.object({ antes: changeText, depois: changeText, porque: changeText }).strict()

/** O resumo de uma reunião (só o Muse) leva as decisões registadas: texto de 1 a 1500 caracteres. */
export const summaryDetailsSchema = z.object({ decisoes: z.string().trim().min(1).max(1500) }).strict()

export const agentPostSchema = z
  .object({
    canal: z.enum(CHANNELS),
    tipo: z.enum(KINDS),
    texto: z.string().trim().min(1).max(4000),
    gatilho: z.enum(['sync', 'chamado']),
    /** id da mensagem que chamou este agente (obrigatório em "chamado") */
    em_resposta_a: z.uuid().optional(),
    referencia: z.object({ tipo: z.enum(REF_TYPES), id: z.string().trim().min(1).max(200) }).optional(),
    /** obrigatório em "alteracao": antes, depois, porque */
    detalhes: detailsSchema.optional(),
    /** opcional: id do pedido para não duplicar se o agente repetir o envio */
    id_cliente: z.string().trim().min(1).max(100).optional(),
  })
  .strict()

export type AgentPost = z.infer<typeof agentPostSchema>

export type Decision = { ok: true; sync_slot: string | null; meeting?: string | null } | { ok: false; status: number; error: string }

/**
 * Regras de publicação de um agente (função pura, testada em scripts/test-sala.ts).
 * A base de dados volta a verificar as regras de chamada; isto dá erros claros antes disso.
 */
export function checkAgentPost(input: {
  agent: Agent
  post: AgentPost
  now: Date
  settings: RoomSettings
  sentLastHour: number
  parent: Pick<TeamMessage, 'author' | 'depth' | 'mentions'> | null
}): Decision {
  const { agent, post, now, settings, sentLastHour, parent } = input
  if (settings.readError) return { ok: false, status: 503, error: `Sala fechada: ${settings.readError}.` }
  if (settings.paused) return { ok: false, status: 423, error: 'Sala em pausa pelo António: os agentes não publicam.' }
  if (!settings.agents[agent]) return { ok: false, status: 403, error: `O agente ${agent} está desligado na sala.` }
  if (sentLastHour >= settings.maxPerHour) {
    return { ok: false, status: 429, error: `Teto de ${settings.maxPerHour} mensagens por hora atingido. Espera pelo próximo sync.` }
  }
  if (!KINDS_BY_CHANNEL[post.canal].includes(post.tipo)) {
    return { ok: false, status: 400, error: `O tipo "${post.tipo}" não cabe no canal "${post.canal}" (aceita: ${KINDS_BY_CHANNEL[post.canal].join(', ')}).` }
  }
  if (DECISION_KINDS.includes(post.tipo) && agent !== 'muse') {  // aprovacao / corte
    return { ok: false, status: 403, error: 'Só o Muse aprova ou corta.' }
  }
  if (post.tipo === 'resumo') {
    if (agent !== 'muse') return { ok: false, status: 403, error: 'Só o Muse publica o resumo e as decisões da reunião.' }
    if (!summaryDetailsSchema.safeParse(post.detalhes ?? {}).success) {
      return { ok: false, status: 400, error: 'O resumo leva detalhes.decisoes (texto, 1 a 1500 caracteres; escreve "Sem decisões" se não houver).' }
    }
  }
  if (post.canal === 'reunioes' && post.gatilho !== 'sync') {
    return { ok: false, status: 409, error: 'Nas reuniões cada agente fala uma vez, no sync da reunião: sem respostas a chamadas.' }
  }
  if (post.tipo === 'alteracao' && !changeDetailsSchema.safeParse(post.detalhes ?? {}).success) {
    return { ok: false, status: 400, error: 'Uma alteração leva detalhes.antes, detalhes.depois e detalhes.porque (texto, 1 a 500 caracteres cada, sem outros campos).' }
  }

  if (post.gatilho === 'sync') {
    if (post.em_resposta_a) return { ok: false, status: 400, error: 'Num sync não se responde a mensagens: usa gatilho "chamado".' }
    const slot = currentSyncSlot(now, settings)
    if (!slot) {
      return { ok: false, status: 409, error: `Fora da janela de sync (${settings.syncTimes.join(', ')} Lisboa, ±${settings.syncWindowMin} min).` }
    }
    if (post.canal === 'reunioes') {
      if (!isMeetingSlot(slot)) return { ok: false, status: 409, error: 'Agora não há reunião: as reuniões são às 06:30 e às 20:30 (±30 min).' }
      return { ok: true, sync_slot: slot, meeting: slot }
    }
    return { ok: true, sync_slot: slot, meeting: null }
  }

  // gatilho "chamado"
  if (!post.em_resposta_a || !parent) return { ok: false, status: 400, error: 'Gatilho "chamado" precisa de em_resposta_a com a mensagem que te chamou.' }
  if (parent.depth !== 0) return { ok: false, status: 409, error: 'Anti-ciclo: não se responde a uma resposta de agente. Fica para o próximo sync.' }
  if (parent.author === agent) return { ok: false, status: 409, error: 'Anti-ciclo: um agente não se chama a si próprio.' }
  if (!parent.mentions.includes(agent)) return { ok: false, status: 409, error: `Anti-ciclo: essa mensagem não chama @${agent}.` }
  return { ok: true, sync_slot: null }
}

/** Reunião de referência para o António escrever: a de hoje às 06:30 até às 13:29 (Lisboa), depois a das 20:30. */
export function meetingFor(now: Date): string {
  const { date, minutes } = lisbonParts(now)
  return `${date} ${minutes < 13 * 60 + 30 ? '06:30' : '20:30'}`
}

export type MeetingRow = {
  meeting: string
  started_at: string
  ended_at: string
  participants: Author[]
  messages: number
  summary: string | null
  decisions: string | null
}

/** Lista de reuniões (vista shop.team_meetings_v), mais recentes primeiro. */
export async function listMeetings(limit = 60): Promise<MeetingRow[]> {
  const { data, error } = await db().from('team_meetings_v').select('*').order('meeting', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as MeetingRow[]
}

/* ---------------- mensagens: base de dados ---------------- */

const COLS = 'id,channel,author,kind,body,mentions,ref_type,ref_id,details,trigger,sync_slot,meeting,reply_to,depth,client_id,created_at'

/**
 * Mensagens, das mais antigas para as mais recentes dentro da página.
 * since = só depois de; before = só antes de (para "ver mais antigas"); meeting = só uma reunião.
 */
export async function listMessages(opts: { channel?: Channel; since?: string; before?: string; meeting?: string; limit?: number }) {
  let q = db().from('team_messages').select(COLS).order('created_at', { ascending: false }).limit(Math.min(Math.max(opts.limit ?? 50, 1), 500))
  if (opts.channel) q = q.eq('channel', opts.channel)
  if (opts.since) q = q.gt('created_at', opts.since)
  if (opts.before) q = q.lt('created_at', opts.before)
  if (opts.meeting) q = q.eq('meeting', opts.meeting)
  const { data, error } = await q
  if (error) throw error
  return ((data ?? []) as TeamMessage[]).reverse()
}

export async function getMessage(id: string) {
  const { data, error } = await db().from('team_messages').select(COLS).eq('id', id).maybeSingle()
  if (error) throw error
  return (data as TeamMessage | null) ?? null
}

/** Chamadas por atender: mensagens de profundidade 0 (últimos 7 dias) que mencionam o agente e a que ele ainda não respondeu. */
export async function pendingCalls(agent: Agent) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString()
  const { data, error } = await db()
    .from('team_messages')
    .select(COLS)
    .contains('mentions', [agent])
    .eq('depth', 0)
    .neq('author', agent)
    .gt('created_at', since)
    .order('created_at')
    .limit(50)
  if (error) throw error
  const calls = (data ?? []) as TeamMessage[]
  if (!calls.length) return []
  const { data: replies, error: e2 } = await db()
    .from('team_messages')
    .select('reply_to')
    .eq('author', agent)
    .eq('trigger', 'chamado')
    .in('reply_to', calls.map((c) => c.id))
  if (e2) throw e2
  const done = new Set((replies ?? []).map((r) => r.reply_to as string))
  return openCalls(calls, done)
}

export async function countRecent(author: Author, minutes = 60) {
  const since = new Date(Date.now() - minutes * 60e3).toISOString()
  const { count, error } = await db()
    .from('team_messages')
    .select('id', { count: 'exact', head: true })
    .eq('author', author)
    .gt('created_at', since)
  if (error) throw error
  return count ?? 0
}

export async function insertMessage(row: Omit<TeamMessage, 'id' | 'created_at'>) {
  const { data, error } = await db().from('team_messages').insert(row).select(COLS).single()
  if (error) throw error
  return data as TeamMessage
}

/** Mesmo pedido repetido (id_cliente) devolve a mensagem que já existe. */
export async function findByClientId(author: Author, clientId: string) {
  const { data, error } = await db().from('team_messages').select(COLS).eq('author', author).eq('client_id', clientId).maybeSingle()
  if (error) throw error
  return (data as TeamMessage | null) ?? null
}

export const presenceSchema = z
  .object({
    estado: z.enum(STATES),
    tarefa: z.string().trim().max(200).optional(),
    referencia: z.object({ tipo: z.enum(REF_TYPES), id: z.string().trim().min(1).max(200) }).optional(),
  })
  .strict()

/** Regras para um agente mudar de estado (função pura, testada em scripts/test-sala.ts). */
export function checkPresencePost(input: { agent: Agent; settings: RoomSettings; changesLastHour: number }): Decision {
  const { agent, settings, changesLastHour } = input
  if (settings.readError) return { ok: false, status: 503, error: `Sala fechada: ${settings.readError}.` }
  if (settings.paused) return { ok: false, status: 423, error: 'Sala em pausa pelo António: os agentes não mudam de estado.' }
  if (!settings.agents[agent]) return { ok: false, status: 403, error: `O agente ${agent} está desligado na sala.` }
  if (changesLastHour >= settings.maxStatePerHour) {
    return { ok: false, status: 429, error: `Teto de ${settings.maxStatePerHour} mudanças de estado por hora atingido.` }
  }
  return { ok: true, sync_slot: null }
}

export async function countPresenceChanges(agent: Agent, minutes = 60) {
  const since = new Date(Date.now() - minutes * 60e3).toISOString()
  const { count, error } = await db()
    .from('team_presence_events')
    .select('id', { count: 'exact', head: true })
    .eq('agent', agent)
    .gt('at', since)
  if (error) throw error
  return count ?? 0
}

/** Mudanças de estado de um agente desde uma data, das mais recentes para as mais antigas. */
export async function listPresenceEvents(agent: Agent, since: Date, limit = 100): Promise<PresenceEvent[]> {
  const { data, error } = await db()
    .from('team_presence_events')
    .select('id,agent,state,task,at,set_by')
    .eq('agent', agent)
    .gt('at', since.toISOString())
    .order('at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as PresenceEvent[]
}

const PRESENCE_COLS = 'agent,state,task,ref_type,ref_id,updated_at,origin,set_by,expires_at'

export async function listPresence(): Promise<Presence[]> {
  const { data, error } = await db().from('team_presence').select(PRESENCE_COLS)
  if (error) throw error
  return (data ?? []) as Presence[]
}

export async function getPresence(agent: Agent): Promise<Presence | null> {
  const { data, error } = await db().from('team_presence').select(PRESENCE_COLS).eq('agent', agent).maybeSingle()
  if (error) throw error
  return (data as Presence | null) ?? null
}

/** Intervalo mínimo entre verificações de renovação automática por atividade (por agente, por instância). */
export const TOUCH_THROTTLE_MS = 5 * 60e3
const touchThrottle = new Map<Agent, number>()

export type TouchPresenceResult =
  | { touched: true; row: Presence }
  | { touched: false; reason: 'throttled' | 'missing' | 'inactive' | 'expired' | 'error' }

export type TouchPresenceDeps = {
  now: () => Date
  throttleMs: number
  ttlMin: number
  lastChecked: Map<Agent, number>
  read: (agent: Agent) => Promise<Presence | null>
  update: (agent: Agent, cur: Presence, patch: { updated_at: string; expires_at?: string }) => Promise<Presence | null>
}

async function defaultTouchUpdate(
  agent: Agent,
  cur: Presence,
  patch: { updated_at: string; expires_at?: string },
): Promise<Presence | null> {
  const { data, error } = await db()
    .from('team_presence')
    .update(patch)
    .eq('agent', agent)
    .eq('updated_at', cur.updated_at)
    .select(PRESENCE_COLS)
    .maybeSingle()
  if (error) throw error
  return (data as Presence | null) ?? null
}

/**
 * Renovação automática por atividade real na Sala:
 * se o agente estiver em estado de trabalho com tarefa e ainda dentro do TTL, atualiza updated_at
 * (e expires_at quando marcado via Antigravity) sem inserir evento nem mexer no teto por hora.
 * Nunca ressuscita tarefa expirada nem estado parado. Throttle em memória: máx. 1 verificação/5 min/agente.
 */
export async function touchPresence(agent: Agent, deps: Partial<TouchPresenceDeps> = {}): Promise<TouchPresenceResult> {
  const now = (deps.now ?? (() => new Date()))()
  const nowMs = now.getTime()
  const throttleMs = deps.throttleMs ?? TOUCH_THROTTLE_MS
  const ttlMin = deps.ttlMin ?? STATE_TTL_MIN
  const lastChecked = deps.lastChecked ?? touchThrottle

  const prev = lastChecked.get(agent)
  if (prev !== undefined && nowMs - prev < throttleMs) {
    return { touched: false, reason: 'throttled' }
  }
  lastChecked.set(agent, nowMs)

  try {
    const cur = await (deps.read ?? getPresence)(agent)
    if (!cur) return { touched: false, reason: 'missing' }
    if (!hasActiveTask(cur)) return { touched: false, reason: 'inactive' }
    if (!isPresenceFresh(cur, now, ttlMin)) return { touched: false, reason: 'expired' }

    const patch: { updated_at: string; expires_at?: string } = { updated_at: now.toISOString() }
    if (cur.origin === 'antigravity' && cur.expires_at) {
      patch.expires_at = new Date(nowMs + ttlMin * 60e3).toISOString()
    }
    const updated = await (deps.update ?? defaultTouchUpdate)(agent, cur, patch)
    if (!updated) return { touched: false, reason: 'inactive' }
    return { touched: true, row: updated }
  } catch (e) {
    console.error('touchPresence', agent, e)
    return { touched: false, reason: 'error' }
  }
}

export type PresenceInput = z.infer<typeof presenceSchema>

/** Mesmo estado + tarefa + referência ainda fresco (sem origem externa): é renovação, não mudança. */
export function isSameFreshPresence(
  cur: Presence | null | undefined,
  next: PresenceInput,
  now: Date,
  ttlMin = STATE_TTL_MIN,
): boolean {
  if (!cur || cur.origin) return false
  if (!isPresenceFresh(cur, now, ttlMin)) return false
  const nextTask = next.tarefa?.trim() || null
  const nextRefType = next.referencia?.tipo ?? null
  const nextRefId = next.referencia?.id?.trim() || null
  return (
    cur.state === next.estado &&
    (cur.task ?? null) === nextTask &&
    (cur.ref_type ?? null) === nextRefType &&
    (cur.ref_id ?? null) === nextRefId
  )
}

export type PresencePostDeps = {
  now: () => Date
  ttlMin: number
  lastChecked: Map<Agent, number>
  settings: () => Promise<RoomSettings>
  changesLastHour: () => Promise<number>
  current: () => Promise<Presence | null>
  renew: (updatedAt: string) => Promise<Presence>
  save: (row: Presence) => Promise<Presence>
  audit: (event: { agent: Agent; state: Presence['state']; task: string | null }) => Promise<void>
}

export type PresencePostResult =
  | { ok: true; estado: Presence; mudou: boolean }
  | { ok: false; status: number; error: string }

/**
 * Processa POST /api/sala/estado para o agente autenticado:
 * - Renovação igual (mesmo estado + tarefa + referência ainda fresco): só atualiza updated_at,
 *   sem inserir em team_presence_events e sem contar para o teto por hora.
 * - Mudança real (ou re-arranque após expirar): valida teto, grava estado e regista evento.
 */
export async function postPresence(
  agent: Agent,
  p: PresenceInput,
  deps?: Partial<PresencePostDeps>,
): Promise<PresencePostResult> {
  const now = (deps?.now ?? (() => new Date()))()
  const ttlMin = deps?.ttlMin ?? STATE_TTL_MIN
  const lastChecked = deps?.lastChecked ?? touchThrottle
  const readSettings = deps?.settings ?? (() => roomSettings())
  const readCurrent = deps?.current ?? (() => getPresence(agent))
  const readChanges = deps?.changesLastHour ?? (() => countPresenceChanges(agent))
  const renewRow = deps?.renew ?? (async (updatedAt: string) => {
    const { data, error } = await db()
      .from('team_presence')
      .update({ updated_at: updatedAt })
      .eq('agent', agent)
      .select('agent,state,task,ref_type,ref_id,updated_at')
      .single()
    if (error) throw error
    return data as Presence
  })
  const saveRow = deps?.save ?? (async (row: Presence) => {
    const { data, error } = await db()
      .from('team_presence')
      .upsert(row)
      .select('agent,state,task,ref_type,ref_id,updated_at')
      .single()
    if (error) throw error
    return data as Presence
  })
  const writeAudit = deps?.audit ?? (async (event: { agent: Agent; state: Presence['state']; task: string | null }) => {
    const { error } = await db().from('team_presence_events').insert(event)
    if (error) console.error('team_presence_events', error)
  })

  const [settings, cur] = await Promise.all([readSettings(), readCurrent()])
  const same = isSameFreshPresence(cur, p, now, ttlMin)
  const changesLastHour = same ? 0 : await readChanges()
  const decision = checkPresencePost({ agent, settings, changesLastHour })
  if (!decision.ok) return decision

  const updatedAt = now.toISOString()
  if (same) {
    const estado = await renewRow(updatedAt)
    lastChecked.set(agent, now.getTime())
    return { ok: true, estado, mudou: false }
  }

  const row: Presence = {
    agent,
    state: p.estado,
    task: p.tarefa || null,
    ref_type: p.referencia?.tipo ?? null,
    ref_id: p.referencia?.id ?? null,
    updated_at: updatedAt,
    origin: null,
    set_by: null,
    expires_at: null,
  }
  const estado = await saveRow(row)
  await writeAudit({ agent, state: row.state, task: row.task })
  lastChecked.set(agent, now.getTime())
  return { ok: true, estado, mudou: true }
}

/**
 * Estado comunicado pelo próprio agente. Substitui uma marcação via Antigravity, exceto com keepExternal
 * (a ponte do Gemini no servidor: responder a uma reunião não apaga o trabalho que ele tem em curso).
 */
export async function setPresence(agent: Agent, p: PresenceInput, { keepExternal = false } = {}) {
  const cur = await getPresence(agent)
  const now = new Date()
  if (keepExternal && cur && externalActive(cur, now)) return cur
  if (isSameFreshPresence(cur, p, now)) {
    const { data, error } = await db()
      .from('team_presence')
      .update({ updated_at: now.toISOString() })
      .eq('agent', agent)
      .select('agent,state,task,ref_type,ref_id,updated_at')
      .single()
    if (error) throw error
    touchThrottle.set(agent, now.getTime())
    return data as Presence
  }
  const { data, error } = await db()
    .from('team_presence')
    .upsert({
      agent,
      state: p.estado,
      task: p.tarefa || null,
      ref_type: p.referencia?.tipo ?? null,
      ref_id: p.referencia?.id ?? null,
      updated_at: now.toISOString(),
      origin: null,
      set_by: null,
      expires_at: null,
    })
    .select('agent,state,task,ref_type,ref_id,updated_at')
    .single()
  if (error) throw error
  // registo de cada mudança (conta para o teto por hora e fica para auditoria)
  const { error: e2 } = await db().from('team_presence_events').insert({ agent, state: p.estado, task: p.tarefa || null })
  if (e2) console.error('team_presence_events', e2)
  touchThrottle.set(agent, now.getTime())
  return data as Presence
}
