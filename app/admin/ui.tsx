import Link from 'next/link'
import { STATUS_LABEL, displayName, driveThumb, type ListingStatus, type ListingSummary } from '@/lib/listings'

export function Badge({ status }: { status: ListingStatus }) {
  return <span className={`badge ${status}`}>{STATUS_LABEL[status]}</span>
}

export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null
  return <div className={`alert ${error ? 'error' : 'ok'}`}>{error ?? ok}</div>
}

export const money = (n: number) => Number(n).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' })

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' }) : '—'

export function ListingRow({ l }: { l: ListingSummary }) {
  const cover = l.image_drive_ids[0]
  return (
    <li>
      <Link href={`/admin/anuncios/${l.id}`} className="row">
        {cover ? <img src={driveThumb(cover, 200)} alt="" loading="lazy" /> : <div className="thumb-empty" />}
        <div>
          <div className="t">{displayName(l)}</div>
          <div className="s">{[l.niche, when(l.created_at)].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="r">
          <span className="price">{money(l.price)}</span>
          <Badge status={l.status} />
        </div>
      </Link>
    </li>
  )
}
