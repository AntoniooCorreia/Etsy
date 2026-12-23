import { agentFromRequest, touchPresence, type Agent } from '@/lib/team'
import { addUsageRecord, currentUsage, invalidateUsageCache } from '@/lib/usage'
import {
  PERIOD_LABEL,
  PERIOD_MS,
  PROVIDER_PERIODS,
  USAGE_PROVIDERS,
  round2,
  type NewRecord,
  type UsagePeriod,
  type UsageProvider,
  type UsageRecord,
} from '@/lib/usage-shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }
const ISO_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/
const SLACK_MS = 5 * 60e3

/** Fornecedores que cada agente da Sala pode reportar. */
export const AGENT_ALLOWED_PROVIDERS: Record<Agent, readonly UsageProvider[]> = {
  muse: USAGE_PROVIDERS,
  claude: ['claude'],
  gemini: ['antigravity_gemini', 'antigravity_outros'],
}

export type SalaUsageDeps = {
  agentFromRequest: (req: Request) => Agent | null
  listCurrent: () => Promise<UsageRecord[]>
  saveRecord: (record: NewRecord) => Promise<UsageRecord>
  invalidateCache: () => void
  touchPresence?: (agent: Agent) => Promise<unknown>
  now: () => Date
}

const defaultDeps: SalaUsageDeps = {
  agentFromRequest: (req) => agentFromRequest(req),
  listCurrent: () => currentUsage(),
  saveRecord: (record) => addUsageRecord(record, 'muse'),
  invalidateCache: () => invalidateUsageCache(),
  touchPresence: (agent) => touchPresence(agent),
  now: () => new Date(),
}

const cleanText = (s: string) => s.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()

/**
 * GET /api/sala/usage — devolve os registos atuais de usage (exige token de agente).
 */
export async function handleSalaUsageGet(req: Request, deps: SalaUsageDeps = defaultDeps): Promise<Response> {
  const agent = deps.agentFromRequest(req)
  if (!agent) {
    return Response.json({ error: 'Token em falta ou inválido.' }, { status: 401, headers: HEADERS })
  }
  try {
    const [registos] = await Promise.all([deps.listCurrent(), deps.touchPresence?.(agent)])
    return Response.json({ registos, server_now: deps.now().toISOString() }, { headers: HEADERS })
  } catch (e) {
    console.error('sala usage GET', e)
    return Response.json({ error: 'Não consegui ler a usage.' }, { status: 500, headers: HEADERS })
  }
}

/**
 * POST /api/sala/usage — permite aos agentes reportar usage real sem gastar créditos de IA.
 * - Muse: qualquer provider; Claude: só claude; Gemini: só antigravity_gemini e antigravity_outros.
 * - observed_at = hora do servidor; recorded_by = 'muse' (restrição da BD) com source prefixada pelo agente real.
 * - Invalida a cache partilhada de usage ao gravar.
 */
export async function handleSalaUsagePost(req: Request, deps: SalaUsageDeps = defaultDeps): Promise<Response> {
  const agent = deps.agentFromRequest(req)
  if (!agent) {
    return Response.json({ error: 'Token em falta ou inválido.' }, { status: 401, headers: HEADERS })
  }

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return Response.json({ error: 'Corpo JSON inválido.' }, { status: 400, headers: HEADERS })
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Response.json({ error: 'Corpo JSON tem de ser um objeto.' }, { status: 400, headers: HEADERS })
  }
  const body = raw as Record<string, unknown>

  const provider = typeof body.provider === 'string' ? (body.provider.trim() as UsageProvider) : ('' as UsageProvider)
  if (!USAGE_PROVIDERS.includes(provider)) {
    return Response.json({ error: 'Fornecedor inválido.' }, { status: 400, headers: HEADERS })
  }

  if (!AGENT_ALLOWED_PROVIDERS[agent].includes(provider)) {
    return Response.json({ error: `O agente ${agent} não pode reportar usage de ${provider}.` }, { status: 403, headers: HEADERS })
  }

  const period = typeof body.period === 'string' ? (body.period.trim() as UsagePeriod) : ('' as UsagePeriod)
  if (!PROVIDER_PERIODS[provider].includes(period)) {
    return Response.json({ error: `Período inválido para ${provider}.` }, { status: 400, headers: HEADERS })
  }

  const measure = body.measure
  if (measure !== 'usado' && measure !== 'restante') {
    return Response.json({ error: 'measure tem de ser "usado" ou "restante".' }, { status: 400, headers: HEADERS })
  }

  const pctRaw = body.pct
  if (typeof pctRaw !== 'number' || !Number.isFinite(pctRaw) || pctRaw < 0 || pctRaw > 100) {
    return Response.json({ error: 'pct tem de ser um número entre 0 e 100.' }, { status: 400, headers: HEADERS })
  }
  const pct = round2(pctRaw)

  if (typeof body.source !== 'string') {
    return Response.json({ error: 'source é obrigatório.' }, { status: 400, headers: HEADERS })
  }
  const sourceClean = cleanText(body.source)
  if (sourceClean.length < 2) {
    return Response.json({ error: 'source tem de ter pelo menos 2 caracteres.' }, { status: 400, headers: HEADERS })
  }
  const prefix = `${agent}: `
  const prefixedSource = sourceClean.toLowerCase().startsWith(prefix) ? sourceClean : `${prefix}${sourceClean}`
  if (prefixedSource.length > 200) {
    return Response.json({ error: 'source excede o limite de 200 caracteres (com prefixo do agente).' }, { status: 400, headers: HEADERS })
  }

  let note: string | null = null
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    if (typeof body.note !== 'string') {
      return Response.json({ error: 'note tem de ser texto.' }, { status: 400, headers: HEADERS })
    }
    const cleanedNote = cleanText(body.note)
    if (cleanedNote.length > 300) {
      return Response.json({ error: 'note vai até 300 caracteres.' }, { status: 400, headers: HEADERS })
    }
    note = cleanedNote || null
  }

  const now = deps.now()
  let resetsAt: string | null = null
  if (body.resets_at !== undefined && body.resets_at !== null && body.resets_at !== '') {
    if (typeof body.resets_at !== 'string' || !ISO_TZ.test(body.resets_at.trim())) {
      return Response.json({ error: 'resets_at tem de ser uma data ISO válida com fuso horário.' }, { status: 400, headers: HEADERS })
    }
    const ts = Date.parse(body.resets_at.trim())
    if (Number.isNaN(ts)) {
      return Response.json({ error: 'resets_at inválido.' }, { status: 400, headers: HEADERS })
    }
    if (ts <= now.getTime()) {
      return Response.json({ error: 'resets_at tem de estar no futuro.' }, { status: 400, headers: HEADERS })
    }
    const maxMs = PERIOD_MS[period]
    if (maxMs && ts - now.getTime() > maxMs + SLACK_MS) {
      return Response.json({ error: `resets_at fica fora do período (${PERIOD_LABEL[period].toLowerCase()}).` }, { status: 400, headers: HEADERS })
    }
    resetsAt = new Date(ts).toISOString()
  }

  const record: NewRecord = {
    provider,
    period,
    measure,
    pct,
    resets_at: resetsAt,
    observed_at: now.toISOString(),
    source: prefixedSource,
    note,
  }

  try {
    const [saved] = await Promise.all([deps.saveRecord(record), deps.touchPresence?.(agent)])
    deps.invalidateCache()
    return Response.json({ ok: true, registo: saved }, { status: 201, headers: HEADERS })
  } catch (e) {
    console.error('sala usage POST', e)
    return Response.json({ error: 'Não consegui gravar o registo de usage.' }, { status: 500, headers: HEADERS })
  }
}

export async function GET(req: Request) {
  return handleSalaUsageGet(req)
}

export async function POST(req: Request) {
  return handleSalaUsagePost(req)
}
