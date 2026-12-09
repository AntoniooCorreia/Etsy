import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { db, type Product } from '@/lib/db'
import { formatPrice } from '@/lib/format'

export const dynamic = 'force-dynamic'

async function load(slug: string) {
  const { data } = await db().from('products').select('*').eq('slug', slug).eq('status', 'published').maybeSingle()
  return (data as Product | null) ?? null
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await load((await params).slug)
  if (!p) return {}
  return {
    title: p.title,
    description: p.subtitle ?? undefined,
    openGraph: { images: [`/api/preview/${p.slug}/dashboard`] },
  }
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ erro?: string }>
}) {
  const { slug } = await params
  const { erro } = await searchParams
  const p = await load(slug)
  if (!p) notFound()
  const previews = ['dashboard', ...p.spec.workbook.sheets.map((_, i) => String(i))]

  return (
    <div className="product">
      <div className="gallery">
        {previews.map((s) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={s} src={`/api/preview/${p.slug}/${s}`} alt={`${p.title} — preview`} loading="lazy" />
        ))}
        <div className="desc">{p.description}</div>
        <div className="tags">{p.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
      </div>
      <aside className="buy">
        <h1>{p.title}</h1>
        <p className="subtitle">{p.subtitle}</p>
        <div className="price">{formatPrice(p.price_cents, p.currency)}</div>
        {erro === 'consentimento' && (
          <div className="notice">Please tick the box below to continue.</div>
        )}
        <form action="/api/checkout" method="post">
          <input type="hidden" name="slug" value={p.slug} />
          <label className="consent">
            <input type="checkbox" name="consent" value="yes" required />
            <span>
              I want immediate access to this digital download and I understand that I lose my right of withdrawal once the download is made available.
            </span>
          </label>
          <button className="btn" type="submit">Buy and download</button>
        </form>
        <ul style={{ fontSize: 14, color: 'var(--muted)', paddingLeft: 18 }}>
          <li>Instant download (.xlsx)</li>
          <li>Works in Excel 2019+ and Google Sheets</li>
          <li>Secure payment by Stripe</li>
        </ul>
        <p className="ai-note">This template was created with AI assistance and automatically checked for formula errors.</p>
      </aside>
    </div>
  )
}
