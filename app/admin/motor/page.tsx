import Link from 'next/link'
import { db, FILES_BUCKET, type Niche, type Product, type Run } from '@/lib/db'
import { env } from '@/lib/env'
import { etsyStatus } from '@/lib/etsy'
import { formatPrice } from '@/lib/format'
import { researchNow, produceNow, setNiche, setProduct, etsyDraft } from './actions'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
export const metadata = { title: 'Admin', robots: { index: false } }

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '—'
}

export default async function Admin({ searchParams }: { searchParams: Promise<{ msg?: string; etsy?: string }> }) {
  const { msg, etsy } = await searchParams
  const [niches, products, runs, orders, etsyLinks] = await Promise.all([
    db().from('niches').select('*').order('created_at', { ascending: false }),
    db().from('products').select('*').order('created_at', { ascending: false }).limit(100),
    db().from('runs').select('*').order('started_at', { ascending: false }).limit(12),
    db().from('orders').select('product_id, amount_cents'),
    db().from('etsy_listings').select('product_id, listing_id'),
  ])

  const sales = new Map<string, { n: number; cents: number }>()
  for (const o of orders.data ?? []) {
    const s = sales.get(o.product_id) ?? { n: 0, cents: 0 }
    sales.set(o.product_id, { n: s.n + 1, cents: s.cents + o.amount_cents })
  }
  const totalCents = [...sales.values()].reduce((a, b) => a + b.cents, 0)
  const etsyMap = new Map((etsyLinks.data ?? []).map((e) => [e.product_id, e.listing_id]))
  let etsyState = { connected: false, shop_id: null as number | null }
  let etsyConfigured = true
  try { env.etsyApiKey(); etsyState = await etsyStatus() } catch { etsyConfigured = false }

  const prods = (products.data ?? []) as Product[]
  const signed = new Map<string, string>()
  await Promise.all(prods.filter((p) => p.file_path).map(async (p) => {
    const { data } = await db().storage.from(FILES_BUCKET).createSignedUrl(p.file_path!, 600, { download: `${p.slug}.xlsx` })
    if (data) signed.set(p.id, data.signedUrl)
  }))

  return (
    <div className="admin">
      <h1>Motor — painel</h1>
      <p className="muted">
        Publicação automática na loja própria (Plano B, não no Etsy): <b>{env.autoPublish() ? 'ligada' : 'desligada (produtos ficam em review)'}</b> ·
        Nichos automáticos: <b>{env.autoApproveNiches() ? 'ligado' : 'desligado'}</b> ·
        Vendas: <b>{(orders.data ?? []).length}</b> ({formatPrice(totalCents, 'eur')})
      </p>
      {msg && <div className="notice">{msg}</div>}
      {etsy === 'ok' && <div className="notice">Etsy ligado com sucesso.</div>}

      <div className="toolbar">
        <form action={researchNow}><button className="btn small">🔎 Pesquisar nichos agora</button></form>
        <form action={produceNow}><button className="btn small">⚙️ Fabricar 1 produto agora</button></form>
        {etsyConfigured && !etsyState.connected && <a className="btn secondary" href="/api/etsy/connect">Ligar Etsy</a>}
        {etsyState.connected && <span className="pill ok">Etsy ligado (loja {etsyState.shop_id})</span>}
        <Link className="btn secondary" href="/loja">Ver loja</Link>
      </div>
      <p className="muted">Fabricar demora 1 a 3 minutos (a página fica a carregar).</p>

      <h2>Nichos</h2>
      <table>
        <thead><tr><th>Nicho</th><th>Porquê / evidência</th><th>Língua</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {((niches.data ?? []) as Niche[]).map((n) => (
            <tr key={n.id}>
              <td><b>{n.name}</b><div className="muted">{n.audience}</div></td>
              <td>
                {n.rationale}
                <ul className="muted">
                  {n.evidence.map((e, i) => (
                    <li key={i}>{e.claim}{e.source && <> — <a href={e.source} target="_blank" rel="noreferrer">fonte</a></>}</li>
                  ))}
                </ul>
              </td>
              <td>{n.language}</td>
              <td><span className={`pill ${n.status}`}>{n.status}</span></td>
              <td>
                <div className="row-actions">
                  {n.status !== 'active' && (
                    <form action={setNiche}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="status" value="active" /><button className="btn small">Ativar</button></form>
                  )}
                  {n.status === 'active' && (
                    <form action={produceNow}><input type="hidden" name="niche_id" value={n.id} /><button className="btn small">Fabricar</button></form>
                  )}
                  {n.status !== 'dropped' && (
                    <form action={setNiche}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="status" value="dropped" /><button className="btn danger">Descartar</button></form>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {!niches.data?.length && <tr><td colSpan={5} className="muted">Sem nichos. Carrega em “Pesquisar nichos agora”.</td></tr>}
        </tbody>
      </table>

      <h2>Produtos</h2>
      <table>
        <thead><tr><th>Produto</th><th>Preço</th><th>Vendas</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {prods.map((p) => {
            const s = sales.get(p.id)
            return (
              <tr key={p.id}>
                <td>
                  <b>{p.title}</b>
                  <div className="muted">{p.slug} · {p.language} · {when(p.created_at)}</div>
                  <div className="row-actions" style={{ marginTop: 6 }}>
                    <a href={`/api/preview/${p.slug}/dashboard`} target="_blank" rel="noreferrer">pré-visualização</a>
                    {signed.get(p.id) && <a href={signed.get(p.id)}>descarregar .xlsx</a>}
                    {p.status === 'published' && <a href={`/loja/p/${p.slug}`} target="_blank" rel="noreferrer">página</a>}
                    {etsyMap.get(p.id) && <span className="muted">Etsy #{etsyMap.get(p.id)}</span>}
                  </div>
                </td>
                <td>{formatPrice(p.price_cents, p.currency)}</td>
                <td>{s ? `${s.n} (${formatPrice(s.cents, p.currency)})` : '0'}</td>
                <td><span className={`pill ${p.status}`}>{p.status}</span></td>
                <td>
                  <div className="row-actions">
                    {p.status !== 'published' && (
                      <form action={setProduct}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="published" /><button className="btn small">Publicar</button></form>
                    )}
                    {p.status !== 'archived' && (
                      <form action={setProduct}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="archived" /><button className="btn danger">Arquivar</button></form>
                    )}
                    {etsyState.connected && !etsyMap.get(p.id) && p.status !== 'archived' && (
                      <form action={etsyDraft}><input type="hidden" name="id" value={p.id} /><button className="btn secondary">Rascunho Etsy</button></form>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
          {!prods.length && <tr><td colSpan={5} className="muted">Ainda sem produtos.</td></tr>}
        </tbody>
      </table>

      <h2>Últimas execuções</h2>
      <table>
        <thead><tr><th>Tipo</th><th>Estado</th><th>Início</th><th>Detalhe</th></tr></thead>
        <tbody>
          {((runs.data ?? []) as Run[]).map((r) => (
            <tr key={r.id}>
              <td>{r.kind}</td>
              <td><span className={`pill ${r.status}`}>{r.status}</span></td>
              <td>{when(r.started_at)}</td>
              <td><code>{r.error ?? JSON.stringify(r.detail)}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
