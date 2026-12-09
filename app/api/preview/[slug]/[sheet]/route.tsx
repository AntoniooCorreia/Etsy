import { ImageResponse } from 'next/og'
import { db, type Product } from '@/lib/db'
import { previewFor } from '@/lib/preview'
import { env } from '@/lib/env'

export const runtime = 'nodejs'

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; sheet: string }> }) {
  const { slug, sheet } = await params
  const { data } = await db()
    .from('products')
    .select('spec,title,status')
    .eq('slug', slug)
    .in('status', ['published', 'review'])
    .maybeSingle()
  if (!data) return new Response('Not found', { status: 404 })
  const product = data as Pick<Product, 'spec' | 'title' | 'status'>
  const table = previewFor(product.spec, sheet)
  if (!table) return new Response('Not found', { status: 404 })
  const { primary, accent } = product.spec.workbook.theme
  const cols = table.headers.length

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#F7F5F0', padding: 48, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', fontSize: 22, color: '#666', marginBottom: 8 }}>{product.title.slice(0, 90)}</div>
        <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, color: primary, marginBottom: 28 }}>{table.title}</div>
        <div style={{ display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: 16, boxShadow: '0 8px 30px rgba(0,0,0,0.08)', overflow: 'hidden', flexGrow: 1 }}>
          {table.kind === 'sheet' && (
            <div style={{ display: 'flex', background: primary }}>
              {table.headers.map((h, i) => (
                <div key={i} style={{ display: 'flex', flex: 1, padding: '16px 14px', color: '#fff', fontSize: cols > 7 ? 16 : 20, fontWeight: 700, background: h.computed ? '#555' : primary }}>
                  {h.label}
                </div>
              ))}
            </div>
          )}
          {table.rows.map((r, ri) => (
            <div key={ri} style={{ display: 'flex', borderBottom: '1px solid #eee', background: ri % 2 ? '#FAFAFA' : '#fff' }}>
              {r.map((v, ci) => (
                <div key={ci} style={{
                  display: 'flex', flex: 1, padding: table.kind === 'dashboard' ? '20px 24px' : '14px',
                  fontSize: table.kind === 'dashboard' ? (ci === 1 ? 34 : 26) : cols > 7 ? 15 : 19,
                  fontWeight: table.kind === 'dashboard' && ci === 1 ? 700 : 400,
                  color: table.kind === 'dashboard' && ci === 1 ? primary : table.headers[ci]?.computed ? '#777' : '#222',
                  justifyContent: table.kind === 'dashboard' && ci === 1 ? 'flex-end' : 'flex-start',
                }}>
                  {v}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20, fontSize: 20, color: '#555' }}>
          <div style={{ display: 'flex' }}>Excel · Google Sheets · Digital download</div>
          <div style={{ display: 'flex', color: accent, fontWeight: 700 }}>{env.storeName()}</div>
        </div>
      </div>
    ),
    { width: 1600, height: 1200, headers: { 'Cache-Control': 'public, max-age=3600' } },
  )
}
