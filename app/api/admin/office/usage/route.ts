import { currentAdmin } from '@/lib/session'
import { readUsageSnapshot } from '@/lib/usage'
import type { UsageLiveResponse, UsageLiveSame, UsageLiveSnapshot } from '@/lib/usage-shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export type UsageRouteDeps = {
  isAdmin: () => Promise<boolean>
  readSnapshot: (options: { includeHistory: boolean; now: Date }) => Promise<UsageLiveSnapshot>
  now: () => Date
}

const defaultDeps: UsageRouteDeps = {
  isAdmin: async () => !!(await currentAdmin()),
  readSnapshot: (opts) => readUsageSnapshot(opts),
  now: () => new Date(),
}

/**
 * Leitura leve de Usage para o cartão do Office e para a sala /admin/office/usage.
 * Só lê a nossa própria base de dados (zero chamadas a modelos de IA), exige sessão admin e nunca faz cache.
 * ?v=<versão> devolve resposta mínima { same: true, ... } quando nada mudou; ?historico=1 inclui os últimos registos.
 */
export async function handleUsageLiveGet(req: Request, deps: UsageRouteDeps = defaultDeps): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!(await deps.isAdmin())) {
    return Response.json({ error: 'Não autenticado' }, { status: 401, headers })
  }
  const q = new URL(req.url).searchParams
  const includeHistory = q.get('historico') === '1'
  try {
    const snap = await deps.readSnapshot({ includeHistory, now: deps.now() })
    if (snap.recordsError && snap.apiError) {
      return Response.json({ error: 'Não consegui ler a usage na base de dados.' }, { status: 500, headers })
    }
    const prev = q.get('v')
    const body: UsageLiveResponse =
      prev && prev === snap.v
        ? ({ same: true, v: snap.v, serverNow: snap.serverNow, apiReadAt: snap.api?.readAt ?? null } satisfies UsageLiveSame)
        : snap
    return Response.json(body, { headers })
  } catch (e) {
    console.error('usage ao vivo: erro inesperado', e)
    return Response.json({ error: 'Não consegui ler a usage na base de dados.' }, { status: 500, headers })
  }
}

export async function GET(req: Request) {
  return handleUsageLiveGet(req)
}
