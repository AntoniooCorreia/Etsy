import Link from 'next/link'
import { STATUS_LABEL, displayName, driveThumb, wasPublished, type ListingStatus, type ListingSummary } from '@/lib/listings'
import { categoryLabel } from '@/lib/taxonomy'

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

/** AAAA-MM-DD → 28/12/2026 */
export const dayText = (day: string) => day.split('-').reverse().join('/')

export function CategoryCheck({ ok }: { ok: boolean | null | undefined }) {
  if (ok === true) return <span className="ok-text">validada antes de publicar</span>
  if (ok === false) return <span className="bad-text">não bate com o produto</span>
  return <span className="muted">não validada</span>
}

export function ListingRow({ l, checked, publishedOn }: { l: ListingSummary; checked?: boolean | null; publishedOn?: string }) {
  const date = publishedOn && wasPublished(l.status) ? `publicado ${dayText(publishedOn)}` : `criado ${when(l.created_at)}`
  const cover = l.image_drive_ids[0]
  return (
    <li>
      <Link href={`/admin/anuncios/${l.id}`} className="row">
        {cover ? <img src={driveThumb(cover, 200)} alt="" loading="lazy" /> : <div className="thumb-empty" />}
        <div>
          <div className="t">{displayName(l)}</div>
          <div className="s">{[l.niche, date].filter(Boolean).join(' · ')}</div>
          <div className="s">Categoria: {categoryLabel(l.taxonomy_id)} · <CategoryCheck ok={checked} /></div>
        </div>
        <div className="r">
          <span className="price">{money(l.price)}</span>
          <Badge status={l.status} />
        </div>
      </Link>
    </li>
  )
}
