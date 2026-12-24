import { NextResponse } from 'next/server'
import { agentFromRequest } from '@/lib/team'
import { agentTradingUpdateSchema, applyAgentTradingUpdate, getTradingSnapshot } from '@/lib/trading-activity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }

/**
 * Endpoint autenticado para o Claude Auto trading e para o Maurício (Muse) comunicarem
 * atividade direta do piso de trading (complementa a sincronização automática com o Bottrading).
 *
 * GET  → lê o estado atual dos 4 traders e a fila de aprovações.
 * POST → atualiza estado de Tomás/Rafael/Inês/Maurício, propõe candidata ou (só Muse/Maurício) aprova/corta.
 */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401, headers: HEADERS })
  try {
    const snap = await getTradingSnapshot(false)
    return NextResponse.json(
      {
        agora: snap.now,
        fonte: snap.source,
        resumo: snap.overview,
        traders: snap.traders,
        aprovacoes: snap.approvals,
      },
      { headers: HEADERS },
    )
  } catch (e) {
    console.error('sala trading GET', e)
    return NextResponse.json({ error: 'Não consegui ler o piso de trading.' }, { status: 500, headers: HEADERS })
  }
}

export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401, headers: HEADERS })
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corpo JSON inválido.' }, { status: 400, headers: HEADERS })
  }
  const parsed = agentTradingUpdateSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Pedido inválido.', detalhes: parsed.error.issues }, { status: 400, headers: HEADERS })
  }
  if (parsed.data.decisao && agent !== 'muse') {
    return NextResponse.json({ error: 'Só o Maurício (Muse) aprova, corta ou marca revisão no piso de trading.' }, { status: 403, headers: HEADERS })
  }
  try {
    await applyAgentTradingUpdate(agent, parsed.data)
    const snap = await getTradingSnapshot(true)
    return NextResponse.json({ ok: true, resumo: snap.overview, traders: snap.traders, aprovacoes: snap.approvals }, { headers: HEADERS })
  } catch (e) {
    console.error('sala trading POST', e)
    return NextResponse.json({ error: 'Não consegui atualizar o piso de trading.' }, { status: 500, headers: HEADERS })
  }
}
