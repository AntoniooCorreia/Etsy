import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runAutopilot } from '@/lib/autopilot'

export const runtime = 'nodejs'
export const maxDuration = 300

/** Envia os anúncios prontos como RASCUNHO e sincroniza estados. Nunca publica. */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  return NextResponse.json(await runAutopilot())
}

export const POST = GET
