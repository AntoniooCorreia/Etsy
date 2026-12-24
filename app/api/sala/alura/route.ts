import { addAluraUsage, aluraInputSchema, currentAlura, type AluraInput } from '@/lib/alura'
import type { AluraReading, AluraUsage } from '@/lib/alura-shared'
import { agentFromRequest, touchPresence, type Agent } from '@/lib/team'
import { invalidateUsageCache } from '@/lib/usage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS })

export type SalaAluraDeps = {
  agentFromRequest: (req: Request) => Agent | null
  current: () => Promise<AluraUsage | null>
  save: (input: AluraInput, by: 'muse' | 'claude') => Promise<AluraReading>
  invalidateCache: () => void
  touchPresence: (agent: Agent) => Promise<unknown>
}
const defaultDeps: SalaAluraDeps = {
  agentFromRequest: (req) => agentFromRequest(req),
  current: () => currentAlura(),
  save: (input, by) => addAluraUsage(input, by),
  invalidateCache: () => invalidateUsageCache(),
  touchPresence: (agent) => touchPresence(agent),
}

/** GET /api/sala/alura: a usage do Alura que o painel mostra (token de agente). */
export async function handleSalaAluraGet(req: Request, deps: SalaAluraDeps = defaultDeps): Promise<Response> {
  const agent = deps.agentFromRequest(req)
  if (!agent) return reply({ error: 'Token em falta ou inválido.' }, 401)
  try {
    const [alura] = await Promise.all([deps.current(), deps.touchPresence(agent)])
    return reply({ alura })
  } catch (e) {
    console.error('sala alura GET', e)
    return reply({ error: 'Não consegui ler a usage do Alura.' }, 500)
  }
}

/** POST /api/sala/alura: o Muse ou o Claude registam uma leitura (get_usage do conector é grátis). A hora é a do servidor. */
export async function handleSalaAluraPost(req: Request, deps: SalaAluraDeps = defaultDeps): Promise<Response> {
  const agent = deps.agentFromRequest(req)
  if (!agent) return reply({ error: 'Token em falta ou inválido.' }, 401)
  if (agent === 'gemini') return reply({ error: 'O agente gemini não pode reportar a usage do Alura.' }, 403)
  const parsed = aluraInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const i = parsed.error.issues[0]
    return reply({ error: `Leitura inválida: ${[i?.path.join('.'), i?.message].filter(Boolean).join(': ')}` }, 400)
  }
  try {
    const [registo] = await Promise.all([deps.save(parsed.data, agent), deps.touchPresence(agent)])
    deps.invalidateCache()
    return reply({ ok: true, registo }, 201)
  } catch (e) {
    console.error('sala alura POST', e)
    return reply({ error: 'Não consegui gravar a leitura do Alura.' }, 500)
  }
}

export async function GET(req: Request) {
  return handleSalaAluraGet(req)
}

export async function POST(req: Request) {
  return handleSalaAluraPost(req)
}
