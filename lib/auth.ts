import { timingSafeEqual } from 'node:crypto'
import { env } from './env'

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/**
 * Chamadas automáticas autorizadas:
 * - Vercel Cron envia "Authorization: Bearer <CRON_SECRET>"
 * - o agendador do Supabase envia "x-sync-token: <SYNC_TOKEN>"
 */
export function isCronRequest(req: Request) {
  const secret = env.cronSecret()
  if (secret && safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return true
  const sync = process.env.SYNC_TOKEN
  return !!sync && safeEqual(req.headers.get('x-sync-token') ?? '', sync)
}
