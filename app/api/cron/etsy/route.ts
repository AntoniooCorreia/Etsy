import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { etsyStatus, sendListingToEtsy, resolveTaxonomy } from '@/lib/etsy'
import { listListings } from '@/lib/listings'

export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * Cron diário: pega nos anúncios "prontos" e cria-os como RASCUNHO no Etsy.
 * Nunca publica — isso fica para o dono da loja.
 */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const status = await etsyStatus()
  if (!status.connected || !(await resolveTaxonomy())) {
    return NextResponse.json({ skipped: 'Etsy não ligado ou sem categoria' })
  }
  const ready = await listListings('ready')
  const result = { sent: 0, failed: [] as { slug: string; error: string }[] }
  for (const l of ready) {
    try {
      await sendListingToEtsy(l)
      result.sent++
    } catch (e) {
      result.failed.push({ slug: l.slug, error: (e as Error).message })
    }
  }
  return NextResponse.json(result)
}
