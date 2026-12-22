import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runQueue } from '@/lib/gemini-producao'

export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * Uma vez por dia (08:30 UTC, depois de o teto e a quota da Google renovarem): continua a fila que ficou à espera.
 * Com o modo desligado ou a fila vazia não faz nada.
 */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  return NextResponse.json(await runQueue())
}
