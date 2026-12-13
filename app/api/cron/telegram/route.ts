import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { sendDigest, tgSetup } from '@/lib/telegram'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Resumo da manhã no Telegram (agendador do Supabase). ?setup=1 regista o webhook e devolve o link de ligação. */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  try {
    if (new URL(req.url).searchParams.get('setup') === '1') return NextResponse.json(await tgSetup())
    return NextResponse.json(await sendDigest())
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
