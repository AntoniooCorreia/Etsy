import { z } from 'zod'
import { db } from './db'
import { agentFromRequest, checkPresencePost, countPresenceChanges, externalActive, listPresence, roomSettings, touchPresence, type Agent, type Presence, type RoomSettings } from './team'

/**
 * Estado do Gemini quando trabalha via Antigravity, fora do servidor.
 * Marca-o quem o pôs a trabalhar: o Muse (token dele) ou o António (sessão do painel). Só serve para o Gemini.
 * Repetir o mesmo pedido renova a validade; sem renovação, a marcação expira e o Office mostra o Gemini a descansar.
 */
export type Marker = 'muse' | 'antonio'

/** Validade sem renovação, igual para os dois. */
export const VALID_MIN: Record<Marker, number> = { muse: 30, antonio: 30 }

/** Tira caracteres de controlo e invisíveis e junta os espaços. */
export const cleanTask = (s: string) => s.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()

export const markSchema = z
  .object({
    agente: z.literal('gemini'),
    origem: z.literal('antigravity'),
    estado: z.enum(['a_trabalhar', 'a_rever', 'parado']),
    tarefa: z.string().max(1000).transform(cleanTask).pipe(z.string().min(1).max(200)).optional(),
  })
  .strict()
  .refine((m) => (m.estado === 'parado') === (m.tarefa === undefined), { path: ['tarefa'], message: 'obrigatória a trabalhar ou a rever; não se envia com "parado"' })
export type Mark = z.infer<typeof markSchema>

type Row = Presence & { origin: 'antigravity' | null; set_by: Marker | null; expires_at: string | null }
type Event = { agent: 'gemini'; state: Presence['state']; task: string | null; origin: 'antigravity'; set_by: Marker }
export type MarkDeps = {
  now: () => Date
  settings: () => Promise<RoomSettings>
  changesLastHour: () => Promise<number>
  current: () => Promise<Presence | undefined>
  audit: (e: Event) => Promise<void>
  save: (row: Row) => Promise<void>
  touchPresence?: (agent: Agent) => Promise<unknown>
}

const realDeps: MarkDeps = {
  now: () => new Date(),
  settings: () => roomSettings(),
  changesLastHour: () => countPresenceChanges('gemini'),
  current: async () => (await listPresence()).find((p) => p.agent === 'gemini'),
  audit: async (e) => {
    const { error } = await db().from('team_presence_events').insert(e)
    if (error) throw error
  },
  save: async (row) => {
    const { error } = await db().from('team_presence').upsert(row)
    if (error) throw error
  },
  touchPresence: (agent) => touchPresence(agent),
}

export type MarkResult = { ok: true; estado: Presence | null; mudou: boolean } | { ok: false; status: number; error: string }

export async function markGemini(by: Marker, m: Mark, deps: MarkDeps = realDeps): Promise<MarkResult> {
  const [settings, changes, cur] = await Promise.all([deps.settings(), deps.changesLastHour(), deps.current()])
  const now = deps.now()
  const ours = cur?.origin === 'antigravity'
  const clearing = m.estado === 'parado'
  // renovação = o mesmo pedido, ainda dentro da validade; depois de expirar conta como novo arranque
  const same = ours && externalActive(cur, now) && cur.set_by === by && cur.state === m.estado && cur.task === m.tarefa
  // renovar ou terminar nunca esbarra no teto por hora; mudar de tarefa conta
  const decision = checkPresencePost({ agent: 'gemini', settings, changesLastHour: same || clearing ? 0 : changes })
  if (!decision.ok) return decision
  // terminar só limpa o que foi marcado por esta via; repetir não faz nada
  if (clearing && !ours) return { ok: true, estado: cur ?? null, mudou: false }

  const row: Row = {
    agent: 'gemini',
    state: m.estado,
    task: m.tarefa ?? null,
    ref_type: null,
    ref_id: null,
    updated_at: now.toISOString(),
    origin: clearing ? null : 'antigravity',
    set_by: clearing ? null : by,
    expires_at: clearing ? null : new Date(now.getTime() + VALID_MIN[by] * 60e3).toISOString(),
  }
  // primeiro a auditoria: sem registo de quem marcou, não há marcação
  if (!same) await deps.audit({ agent: 'gemini', state: row.state, task: row.task, origin: 'antigravity', set_by: by })
  await deps.save(row)
  return { ok: true, estado: row, mudou: !same }
}

/** POST /api/sala/antigravity: só com o token do Muse. O António marca pelo painel, com a sessão dele. */
export async function handleMark(req: Request, deps: MarkDeps = realDeps): Promise<Response> {
  const agent = agentFromRequest(req)
  if (!agent) return Response.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (agent !== 'muse') return Response.json({ error: 'Só o Muse (ou o António, no Office) pode marcar o Gemini.' }, { status: 403 })
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return Response.json({ error: 'Corpo JSON inválido.' }, { status: 400 })
  }
  const parsed = markSchema.safeParse(json)
  if (!parsed.success) {
    return Response.json({ error: 'Pedido inválido.', detalhes: parsed.error.issues.map((i) => ({ campo: i.path.join('.'), motivo: i.message })) }, { status: 400 })
  }
  try {
    const [r] = await Promise.all([markGemini('muse', parsed.data, deps), deps.touchPresence?.(agent)])
    return r.ok ? Response.json({ estado: r.estado, mudou: r.mudou }) : Response.json({ error: r.error }, { status: r.status })
  } catch {
    console.error('sala antigravity POST: não consegui gravar')
    return Response.json({ error: 'Não consegui gravar o estado do Gemini.' }, { status: 500 })
  }
}
