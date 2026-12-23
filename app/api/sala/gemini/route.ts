import { NextResponse } from 'next/server'
import { isPresenceCall, mayCallByToken, runGeminiPresence, type GeminiOutcome } from '@/lib/gemini'
import { agentFromRequest, pendingCalls, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const STATUS: Record<GeminiOutcome, number> = { publicada: 201, desligado: 503, ignorada: 409, recusada: 409, sem_reserva: 429, erro: 502 }

/**
 * Chamada de presença do Gemini, pelo Muse. POST /api/sala/gemini, Authorization: Bearer <token do Muse>.
 * Atende o pedido de presença mais recente do António no Geral ("@gemini marca presença"): as regras
 * anti-ciclo não deixam um agente falar fora dos syncs sem ser chamado. O corpo do pedido é ignorado:
 * nem o texto, nem o modelo, nem a chave vêm de fora.
 */
export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (!mayCallByToken(agent)) return NextResponse.json({ error: 'Só o António (no Office) ou o Muse podem chamar o Gemini.' }, { status: 403 })
  try {
    const [calls] = await Promise.all([pendingCalls('gemini'), touchPresence(agent)])
    const call = calls.filter(isPresenceCall).at(-1)
    if (!call) return NextResponse.json({ error: 'Não há nenhum pedido de presença do António ao Gemini por atender no Geral.' }, { status: 409 })
    const r = await runGeminiPresence(call)
    return NextResponse.json({ resultado: r.outcome, ...(r.detail ? { error: r.detail } : {}) }, { status: STATUS[r.outcome] })
  } catch {
    console.error('sala gemini POST: falha antes da chamada')
    return NextResponse.json({ error: 'Não consegui preparar a chamada.' }, { status: 500 })
  }
}
