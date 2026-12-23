import { NextResponse } from 'next/server'
import { agentFromRequest, pendingCalls, roomSettings, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Sala da equipa: chamadas por atender para o agente do token (últimos 7 dias).
 * GET /api/sala/chamadas — Authorization: Bearer <token do agente>
 * Responder a cada uma com POST /api/sala/mensagens, gatilho "chamado" e em_resposta_a = id.
 */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  try {
    const [settings, chamadas] = await Promise.all([roomSettings(), pendingCalls(agent), touchPresence(agent)])
    return NextResponse.json({ agente: agent, pausa: settings.paused, ligado: settings.agents[agent], chamadas })
  } catch (e) {
    console.error('sala chamadas', e)
    return NextResponse.json({ error: 'Não consegui ler as chamadas.' }, { status: 500 })
  }
}
