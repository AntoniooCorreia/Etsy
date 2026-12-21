import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { db, getSetting, setSetting } from './db'
import {
  AGENTS, CHANNELS, KINDS, KINDS_BY_CHANNEL, REF_TYPES, STATES,
  type Agent, type Author, type Channel, type Kind, type Presence, type TeamMessage,
} from './team-shared'

/**
 * Sala da equipa: canal entre António, Muse, Claude e Gemini.
 * O chat é o canal; o registo do Muse continua a ser a fonte de verdade das aprovações.
 * Regras repetidas na base de dados (migração 20261221_team_room.sql).
 */

export * from './team-shared'

/* ---------------- configuração (shop.settings, chave "team_room") ---------------- */

export type RoomSettings = {
  /** true = nenhum agente publica (o António continua a poder escrever). */
  paused: boolean
  /** Agentes que podem publicar; um agente sem token também fica de fora. */
  agents: Record<Agent, boolean>
  /** Horas dos syncs (Lisboa), regra 4 do acordo de 21/12. */
  syncTimes: string[]
  /** Minutos antes/depois de cada sync em que um reporte "sync" é aceite. */
  syncWindowMin: number
  /** Teto de mensagens por agente numa hora (rede de segurança contra ciclos). */
  maxPerHour: number
}

export const DEFAULT_SETTINGS: RoomSettings = {
  paused: false,
  agents: { muse: true, claude: true, gemini: true },
  syncTimes: ['06:30', '07:30', '19:30', '20:30'],
  syncWindowMin: 30,
  maxPerHour: 12,
}

export async function roomSettings(): Promise<RoomSettings> {
  const s = await getSetting<Partial<RoomSettings>>('team_room').catch(() => null)
  return { ...DEFAULT_SETTINGS, ...(s ?? {}), agents: { ...DEFAULT_SETTINGS.agents, ...(s?.agents ?? {}) } }
}

export async function saveRoomSettings(patch: Partial<RoomSettings>) {
  const cur = await roomSettings()
  await setSetting('team_room', { ...cur, ...patch, agents: { ...cur.agents, ...(patch.agents ?? {}) } })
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

/** Diz que agente é dono do token "Authorization: Bearer …", ou null. Comparação em tempo constante. */
export function agentFromRequest(req: Request, envs: Record<string, string | undefined> = process.env): Agent | null {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(\S+)$/.exec(h)
  if (!m) return null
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

function lisbonParts(d: Date) {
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
    detalhes: z.record(z.string(), z.unknown()).optional(),
    /** opcional: id do pedido para não duplicar se o agente repetir o envio */
    id_cliente: z.string().trim().min(1).max(100).optional(),
  })
  .strict()

export type AgentPost = z.infer<typeof agentPostSchema>

export type Decision = { ok: true; sync_slot: string | null } | { ok: false; status: number; error: string }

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
  if (settings.paused) return { ok: false, status: 423, error: 'Sala em pausa pelo António: os agentes não publicam.' }
  if (!settings.agents[agent]) return { ok: false, status: 403, error: `O agente ${agent} está desligado na sala.` }
  if (sentLastHour >= settings.maxPerHour) {
    return { ok: false, status: 429, error: `Teto de ${settings.maxPerHour} mensagens por hora atingido. Espera pelo próximo sync.` }
  }
  if (!KINDS_BY_CHANNEL[post.canal].includes(post.tipo)) {
    return { ok: false, status: 400, error: `O tipo "${post.tipo}" não cabe no canal "${post.canal}" (aceita: ${KINDS_BY_CHANNEL[post.canal].join(', ')}).` }
  }
  if ((post.tipo === 'aprovacao' || post.tipo === 'corte') && agent !== 'muse') {
    return { ok: false, status: 403, error: 'Só o Muse (ou o António) aprova ou corta.' }
  }
  if (post.tipo === 'alteracao') {
    const d = post.detalhes ?? {}
    if (!('antes' in d && 'depois' in d && 'porque' in d)) {
      return { ok: false, status: 400, error: 'Uma alteração leva detalhes.antes, detalhes.depois e detalhes.porque.' }
    }
  }

  if (post.gatilho === 'sync') {
    if (post.em_resposta_a) return { ok: false, status: 400, error: 'Num sync não se responde a mensagens: usa gatilho "chamado".' }
    const slot = currentSyncSlot(now, settings)
    if (!slot) {
      return { ok: false, status: 409, error: `Fora da janela de sync (${settings.syncTimes.join(', ')} Lisboa, ±${settings.syncWindowMin} min).` }
    }
    return { ok: true, sync_slot: slot }
  }

  // gatilho "chamado"
  if (!post.em_resposta_a || !parent) return { ok: false, status: 400, error: 'Gatilho "chamado" precisa de em_resposta_a com a mensagem que te chamou.' }
  if (parent.depth !== 0) return { ok: false, status: 409, error: 'Anti-ciclo: não se responde a uma resposta de agente. Fica para o próximo sync.' }
  if (parent.author === agent) return { ok: false, status: 409, error: 'Anti-ciclo: um agente não se chama a si próprio.' }
  if (!parent.mentions.includes(agent)) return { ok: false, status: 409, error: `Anti-ciclo: essa mensagem não chama @${agent}.` }
  return { ok: true, sync_slot: null }
}

/* ---------------- mensagens: base de dados ---------------- */

const COLS = 'id,channel,author,kind,body,mentions,ref_type,ref_id,details,trigger,sync_slot,reply_to,depth,client_id,created_at'

export async function listMessages(opts: { channel?: Channel; since?: string; limit?: number }) {
  let q = db().from('team_messages').select(COLS).order('created_at', { ascending: false }).limit(Math.min(Math.max(opts.limit ?? 50, 1), 200))
  if (opts.channel) q = q.eq('channel', opts.channel)
  if (opts.since) q = q.gt('created_at', opts.since)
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
  return calls.filter((c) => !done.has(c.id))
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

export async function listPresence(): Promise<Presence[]> {
  const { data, error } = await db().from('team_presence').select('agent,state,task,ref_type,ref_id,updated_at')
  if (error) throw error
  return (data ?? []) as Presence[]
}

export async function setPresence(agent: Agent, p: z.infer<typeof presenceSchema>) {
  const { data, error } = await db()
    .from('team_presence')
    .upsert({
      agent,
      state: p.estado,
      task: p.tarefa || null,
      ref_type: p.referencia?.tipo ?? null,
      ref_id: p.referencia?.id ?? null,
      updated_at: new Date().toISOString(),
    })
    .select('agent,state,task,ref_type,ref_id,updated_at')
    .single()
  if (error) throw error
  return data as Presence
}
