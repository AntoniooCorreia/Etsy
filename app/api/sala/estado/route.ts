import { NextResponse } from 'next/server'
import { AGENTS, agentFromRequest, listPresence, presenceSchema, roomSettings, setPresence, shownPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Office (Alter Ego HQ): estado de cada agente.
 * GET  → estado de todos, como o Office o mostra.
 * POST → o agente do token comunica o seu estado: {"estado":"a_trabalhar"|"a_rever"|"em_reuniao"|"parado","tarefa":"…"}.
 * Cada agente só muda o seu próprio estado. Mudar de estado não publica nada no chat.
 */
export async function GET(req: Request) {
  if (!agentFromRequest(req)) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  try {
    const rows = await listPresence()
    const now = new Date()
    return NextResponse.json({ estados: AGENTS.map((a) => shownPresence(a, rows.find((r) => r.agent === a), now)) })
  } catch (e) {
    console.error('sala estado GET', e)
    return NextResponse.json({ error: 'Não consegui ler os estados.' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corpo JSON inválido.' }, { status: 400 })
  }
  const parsed = presenceSchema.safeParse(json)
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.', detalhes: parsed.error.issues }, { status: 400 })
  try {
    const settings = await roomSettings()
    if (!settings.agents[agent]) return NextResponse.json({ error: `O agente ${agent} está desligado na sala.` }, { status: 403 })
    const estado = await setPresence(agent, parsed.data)
    return NextResponse.json({ estado })
  } catch (e) {
    console.error('sala estado POST', e)
    return NextResponse.json({ error: 'Não consegui gravar o estado.' }, { status: 500 })
  }
}
