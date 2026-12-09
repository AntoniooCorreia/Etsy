import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runAutopilot } from '@/lib/autopilot'
import { runPruner } from '@/lib/pruner'

export const runtime = 'nodejs'
export const maxDuration = 300

const safe = async <T,>(fn: () => Promise<T>) => {
  try {
    return await fn()
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * 1. Envia os anúncios prontos como RASCUNHO e sincroniza estados. Nunca publica.
 * 2. Gestor de limpeza: uma vez por dia (06:00) analisa a loja e desliga a renovação de tudo o que não compensa.
 */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const autopilot = await safe(runAutopilot)
  const force = new URL(req.url).searchParams.get('force') === '1'
  const pruner = await safe(() => runPruner({ force }))
  return NextResponse.json({ autopilot, pruner })
}

export const POST = GET
