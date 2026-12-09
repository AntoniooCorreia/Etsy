import { etsyStatus, resolveTaxonomy, sendListingToEtsy, syncListingState } from './etsy'
import { listListings, updateListing } from './listings'

/**
 * Piloto automático: corre a cada 10 minutos (Supabase pg_cron) e uma vez por dia (Vercel).
 * 1. Desbloqueia envios que ficaram presos.
 * 2. Envia tudo o que está "pronto" para RASCUNHO no Etsy.
 * 3. Lê o estado dos rascunhos (para saber o que já publicaste).
 * Nunca publica.
 */
export async function runAutopilot() {
  const status = await etsyStatus()
  if (!status.connected) return { skipped: 'Etsy não ligado' }
  if (!(await resolveTaxonomy())) return { skipped: 'Sem categoria' }

  const all = await listListings()
  const stale = Date.now() - 10 * 60 * 1000
  for (const l of all) {
    if (l.status === 'sending' && new Date(l.updated_at).getTime() < stale) {
      await updateListing(l.id, { status: 'ready' })
      l.status = 'ready'
    }
  }

  const result = { sent: 0, failed: [] as { slug: string; error: string }[], synced: 0 }
  for (const l of all.filter((x) => x.status === 'ready')) {
    try {
      await sendListingToEtsy(l)
      result.sent++
    } catch (e) {
      result.failed.push({ slug: l.slug, error: (e as Error).message })
    }
  }
  for (const l of all.filter((x) => x.status === 'draft')) {
    try {
      await syncListingState(l)
      result.synced++
    } catch {
      /* segue */
    }
  }
  return result
}
