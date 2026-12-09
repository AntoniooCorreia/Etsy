import Link from 'next/link'
import { db, type Product } from '@/lib/db'
import { formatPrice } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const { data } = await db()
    .from('products')
    .select('id,slug,title,subtitle,price_cents,currency')
    .eq('status', 'published')
    .order('published_at', { ascending: false })
    .limit(60)
  const products = (data ?? []) as Pick<Product, 'id' | 'slug' | 'title' | 'subtitle' | 'price_cents' | 'currency'>[]

  return (
    <>
      <section className="hero">
        <h1>Spreadsheets that do the boring work for you.</h1>
        <p>Ready-made templates for Excel and Google Sheets, each built for one specific job. Buy, download and start using it in minutes.</p>
      </section>
      {products.length === 0 ? (
        <p className="empty">The first templates are being prepared. Check back soon.</p>
      ) : (
        <div className="grid">
          {products.map((p) => (
            <Link key={p.id} href={`/loja/p/${p.slug}`} className="card">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/preview/${p.slug}/dashboard`} alt={p.title} loading="lazy" />
              <div className="body">
                <h3>{p.title}</h3>
                <span style={{ color: 'var(--muted)', fontSize: 14 }}>{p.subtitle}</span>
                <span className="price" style={{ marginTop: 'auto' }}>{formatPrice(p.price_cents, p.currency)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
