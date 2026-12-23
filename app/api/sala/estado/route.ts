import { NextResponse } from 'next/server'
import { AGENTS, agentFromRequest, checkPresencePost, countPresenceChanges, listPresence, presenceSchema, roomSettings, setPresence, shownPresence } from '@/lib/team'
import { activeAgent } from '@/lib/presence-activity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Office (AntonioLabHQ): estado de cada agente.
 * GET  → estado de todos, como o Office o mostra.
 * POST → o agente do token comunica o seu estado: {"estado":"a_trabalhar"|"a_rever"|"em_reuniao"|"parado","tarefa":"…"}.
 * O estado vale 30 min. Qualquer pedido do agente à Sala prolonga-o (lib/presence-activity.ts), até 2 h depois da última vez que o comunicou;
 * quem trabalha sem usar a Sala renova-o, com a tarefa, de 30 em 30 min. Ao acabar, comunica "parado" ou a tarefa seguinte.
 * Sem renovação, sem tarefa ou "parado", o Office mostra o agente a descansar no lounge (signal "descanso").
 * Cada agente só muda o seu próprio estado. Mudar de estado não publica nada no chat.
 * Com a sala em pausa (ou sem configuração legível) o POST é recusado; o GET continua a funcionar,
 * porque ler não muda nada e deixa o agente saber que está em pausa.
 * Teto de mudanças por hora (settings.maxStatePerHour, 20 por omissão).
 */
export async function GET(req: Request) {
  if (!activeAgent(req)) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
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
    const [settings, changesLastHour] = await Promise.all([roomSettings(), countPresenceChanges(agent)])
    const decision = checkPresencePost({ agent, settings, changesLastHour })
    if (!decision.ok) return NextResponse.json({ error: decision.error }, { status: decision.status })
    const estado = await setPresence(agent, parsed.data)
    return NextResponse.json({ estado })
  } catch (e) {
    console.error('sala estado POST', e)
    return NextResponse.json({ error: 'Não consegui gravar o estado.' }, { status: 500 })
  }
}
