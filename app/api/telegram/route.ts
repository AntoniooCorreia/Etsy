import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { handleUpdate, tgConfigured, tgWebhookSecret } from '@/lib/telegram'

export const runtime = 'nodejs'
export const maxDuration = 60

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Webhook do bot do Telegram. Só aceita pedidos com o segredo que registámos no setWebhook. */
export async function POST(req: Request) {
  if (!tgConfigured() || !same(req.headers.get('x-telegram-bot-api-secret-token') ?? '', tgWebhookSecret())) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    await handleUpdate(await req.json())
  } catch (e) {
    console.error('telegram update', e)
  }
  // responde sempre 200 para o Telegram não repetir a mensagem
  return NextResponse.json({ ok: true })
}
