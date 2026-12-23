import { NextResponse } from 'next/server'
import { AGENTS, agentFromRequest, listPresence, postPresence, presenceSchema, shownPresence, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Office (AntonioLabHQ): estado de cada agente.
 * GET  → estado de todos, como o Office o mostra (renova presença ativa do agente autenticado com throttle de 5 min).
 * POST → o agente do token comunica o seu estado: {"estado":"a_trabalhar"|"a_rever"|"em_reuniao"|"parado","tarefa":"…"}.
 * Quem trabalha renova o estado, com a tarefa, pelo menos de 30 em 30 min; ao acabar, comunica "parado" ou a tarefa seguinte.
 * Repetir o mesmo estado+tarefa+referência ainda dentro do TTL só atualiza updated_at, sem registar evento nem gastar o teto por hora.
 * Sem renovação, sem tarefa ou "parado", o Office mostra o agente a descansar no lounge (signal "descanso").
 * Cada agente só muda o seu próprio estado. Mudar de estado não publica nada no chat.
 * Com a sala em pausa (ou sem configuração legível) o POST é recusado; o GET continua a funcionar,
 * porque ler não muda nada e deixa o agente saber que está em pausa.
 * Teto de mudanças por hora (settings.maxStatePerHour, 20 por omissão).
 */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  try {
    const rows = await listPresence()
    const now = new Date()
    const cur = rows.find((r) => r.agent === agent) ?? null
    const touched = await touchPresence(agent, { now: () => now, read: async () => cur })
    const effective = touched.touched ? rows.map((r) => (r.agent === agent ? touched.row : r)) : rows
    return NextResponse.json({ estados: AGENTS.map((a) => shownPresence(a, effective.find((r) => r.agent === a), now)) })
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
    const r = await postPresence(agent, parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ estado: r.estado, mudou: r.mudou })
  } catch (e) {
    console.error('sala estado POST', e)
    return NextResponse.json({ error: 'Não consegui gravar o estado.' }, { status: 500 })
  }
}
