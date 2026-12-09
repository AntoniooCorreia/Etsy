import { timingSafeEqual } from 'node:crypto'
import { env } from './env'

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/** A Vercel envia "Authorization: Bearer <CRON_SECRET>" nas chamadas de cron. */
export function isCronRequest(req: Request) {
  const secret = env.cronSecret()
  if (!secret) return false
  return safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)
}
