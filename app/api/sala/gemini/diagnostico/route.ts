import { NextResponse } from 'next/server'
import { mayAddTaskByToken } from '@/lib/gemini'
import { diagnose } from '@/lib/gemini-diagnostico'
import { agentFromRequest } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Diagnóstico da ligação ao Gemini (Muse ou Claude, por token). O corpo do pedido é ignorado. No máximo 2 chamadas por dia, dentro do teto. */
export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (!mayAddTaskByToken(agent)) return NextResponse.json({ error: 'Só o Muse ou o Claude correm o diagnóstico.' }, { status: 403 })
  try {
    const r = await diagnose()
    return NextResponse.json(r, { status: r.ok ? 200 : 503 })
  } catch {
    console.error('gemini diagnostico: falha interna')
    return NextResponse.json({ error: 'O diagnóstico falhou antes de acabar.' }, { status: 500 })
  }
}
