import { NextResponse } from 'next/server'
import { currentAdmin } from '@/lib/session'
import {
  adminTradingActionSchema,
  getTradingSnapshot,
  recordTradingDecision,
  toggleTradingMeeting,
} from '@/lib/trading-activity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }

/**
 * Piso 2 (Trading Floor): atividade automática ao vivo ligada ao Claude Auto trading (Bottrading).
 * GET  → lê o snapshot (cache de 20 s; ?fresco=1 força atualização imediata).
 * POST → Maurício / António aprova, corta, pede revisão ou abre/fecha reunião pós-teste.
 */
export async function GET(req: Request) {
  if (!(await currentAdmin())) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401, headers: HEADERS })
  }
  const fresh = new URL(req.url).searchParams.get('fresco') === '1'
  try {
    const snap = await getTradingSnapshot(fresh)
    return NextResponse.json(snap, { headers: HEADERS })
  } catch (e) {
    console.error('trading atividade GET', e)
    return NextResponse.json({ error: 'Não consegui ler a atividade do piso de trading.' }, { status: 500, headers: HEADERS })
  }
}

export async function POST(req: Request) {
  if (!(await currentAdmin())) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401, headers: HEADERS })
  }
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corpo JSON inválido.' }, { status: 400, headers: HEADERS })
  }
  const parsed = adminTradingActionSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Pedido inválido.', detalhes: parsed.error.issues }, { status: 400, headers: HEADERS })
  }
  try {
    if (parsed.data.acao === 'decidir') {
      await recordTradingDecision({
        itemId: parsed.data.itemId,
        decision: parsed.data.decisao,
        note: parsed.data.nota,
        by: 'mauricio',
      })
    } else {
      await toggleTradingMeeting(parsed.data.ativa, parsed.data.minutos ?? 20)
    }
    const snap = await getTradingSnapshot(true)
    return NextResponse.json(snap, { headers: HEADERS })
  } catch (e) {
    console.error('trading atividade POST', e)
    return NextResponse.json({ error: 'Não consegui gravar a decisão do Maurício.' }, { status: 500, headers: HEADERS })
  }
}
