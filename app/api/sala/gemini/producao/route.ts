import { NextResponse, after } from 'next/server'
import { z } from 'zod'
import { productionStatus, runQueue, setMode } from '@/lib/gemini-producao'
import { mayCallByToken } from '@/lib/gemini'
import { agentFromRequest, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const body = z
  .object({
    ativo: z.boolean().optional(),
    teto_dia: z.number().int().min(0).max(50).optional(),
    teto_tarefas: z.number().int().min(0).max(50).optional(),
    nota: z.string().trim().max(300).optional(),
  })
  .strict()

/** Estado do modo "Gemini assume produção" e contador do dia. Qualquer agente com token pode ler. */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  try {
    const [status] = await Promise.all([productionStatus(), touchPresence(agent)])
    return NextResponse.json(status)
  } catch {
    console.error('gemini producao GET')
    return NextResponse.json({ error: 'Não consegui ler o estado.' }, { status: 500 })
  }
}

/**
 * Liga, desliga ou muda o teto. Só com o token do Muse (o António usa o Office).
 * Com o modo ligado, este pedido também põe a fila a andar: POST {"ativo": true} outra vez = "corre agora".
 */
export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (!mayCallByToken(agent)) return NextResponse.json({ error: 'Só o Muse ou o António mudam este modo.' }, { status: 403 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido: ativo (true/false), teto_dia, teto_tarefas, nota.' }, { status: 400 })
  try {
    const [r] = await Promise.all([setMode('muse', parsed.data), touchPresence(agent)])
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    if (r.modo.active) after(() => runQueue())
    return NextResponse.json(await productionStatus())
  } catch {
    console.error('gemini producao POST')
    return NextResponse.json({ error: 'Não consegui mudar o modo.' }, { status: 500 })
  }
}
