import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ListingPerformance } from '../../performance'

/** Dashboard de qualquer anúncio da loja (também os antigos, que não passaram pelo motor). */
export default async function EtsyListing({ params }: { params: Promise<{ listingId: string }> }) {
  const { listingId } = await params
  const id = Number(listingId)
  if (!Number.isSafeInteger(id) || id <= 0) notFound()
  return (
    <>
      <div className="crumbs"><Link href="/admin">Visão geral</Link> / anúncio {id}</div>
      <ListingPerformance listingId={id} showTitle />
    </>
  )
}
