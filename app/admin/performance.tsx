import Link from 'next/link'
import { getListingDash } from '@/lib/dash'
import { Bars, dayLabel, monthLabel, num, eur } from './charts'

const DAY = 86_400_000
const DECISION: Record<string, string> = { cut: 'A cortar', watch: 'A vigiar', keep: 'A manter', protected: 'Protegido', new: 'Novo (ainda não avaliado)' }

/** Dashboard de desempenho de um anúncio do Etsy (views, favoritos, vendas, limpeza). */
export async function ListingPerformance({ listingId, showTitle = false }: { listingId: number; showTitle?: boolean }) {
  const d = await getListingDash(listingId)
  const i = d.inv
  if (!i) {
    return (
      <section className="panel">
        <header><h2>Desempenho no Etsy</h2></header>
        <div className="empty-state">Ainda sem números: o Etsy é lido todos os dias às 06:00 (só anúncios ativos).</div>
      </section>
    )
  }
  const ageDays = i.created_at ? Math.max(1, (Date.now() - new Date(i.created_at).getTime()) / DAY) : null
  const vpd = ageDays ? i.views / ageDays : null
  const shopVpd = d.shop.median_views_per_day
  const favRate = i.views ? i.favorers / i.views : null
  const cr = i.views ? d.sales.count / i.views : null
  const last7 = d.views_daily.slice(-7).reduce((a, x) => a + x.views, 0)
  const pct = (v: number | null | undefined, d: number) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`)
  // só compara com a loja quando há uma mediana positiva
  const verdict =
    vpd == null ? null
    : ageDays! < 21 && !(shopVpd && vpd >= shopVpd) ? 'Ainda é novo: o Etsy costuma levar 2–4 semanas a mostrar um anúncio.'
    : !shopVpd ? null
    : vpd >= shopVpd * 2 ? 'Tem bem mais tráfego do que o anúncio típico da loja.'
    : vpd >= shopVpd ? 'Tráfego igual ou acima do anúncio típico da loja.'
    : 'Tráfego abaixo do anúncio típico da loja: título, tags e foto de capa são o primeiro sítio a mexer.'

  return (
    <>
      {showTitle && (
        <div className="page-head">
          <div>
            <h1 style={{ fontSize: 22 }}>{i.title}</h1>
            <p>{i.state === 'active' ? 'Ativo' : 'Já não está ativo'} · criado {i.created_at ? new Date(i.created_at).toLocaleDateString('pt-PT') : '—'}{ageDays ? ` (${Math.floor(ageDays)} dias)` : ''} · {eur(i.price, 2)}</p>
          </div>
          <div className="actions">
            {i.url && <a className="btn accent" href={i.url} target="_blank" rel="noreferrer">Ver no Etsy</a>}
            <Link className="btn" href="/admin/limpeza">Limpeza da loja</Link>
          </div>
        </div>
      )}

      <section className="panel">
        <header><h2>Desempenho no Etsy</h2><span className="muted">atualizado {new Date(i.synced_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' })}</span></header>
        <div className="body">
          <div className="mini-stats">
            <div><span>Views</span><b>{num(i.views)}</b><small>{vpd != null ? `${vpd.toFixed(2)}/dia · loja: ${shopVpd ?? '—'}/dia` : ''}</small></div>
            <div><span>Views 7 dias</span><b>{num(last7)}</b><small>{i.views_30d != null ? `${i.views_30d} em 30 dias` : 'histórico desde 9 dez'}</small></div>
            <div><span>Favoritos</span><b>{num(i.favorers)}</b><small>{favRate != null ? `${pct(favRate, 1)} das views · loja ${pct(d.shop.fav_rate, 1)}` : ''}</small></div>
            <div><span>Vendas</span><b>{num(d.sales.count)}</b><small>{d.sales.sales_30} nos últimos 30 dias</small></div>
            <div><span>Receita</span><b>{eur(d.sales.revenue)}</b><small>{d.sales.last ? `última venda ${new Date(d.sales.last).toLocaleDateString('pt-PT')}` : 'sem vendas'}</small></div>
            <div><span>Conversão</span><b>{pct(cr, 2)}</b><small>loja {pct(d.shop.cr, 2)}</small></div>
          </div>
          {verdict && <div className="verdict" style={{ marginTop: 14 }}>{verdict}</div>}
        </div>
      </section>

      <div className="grid-eq">
        <section className="panel">
          <header><h2>Views por dia</h2></header>
          <div className="body">
            <Bars data={d.views_daily.map((x) => ({ label: dayLabel(x.d), value: x.views, tip: `${dayLabel(x.d)} · ${x.favs} fav.` }))} height={110} every={Math.max(1, Math.ceil(d.views_daily.length / 7))} empty="Ainda sem histórico diário." />
          </div>
        </section>
        <section className="panel">
          <header><h2>Vendas por mês</h2><span className="muted">12 meses</span></header>
          <div className="body">
            <Bars data={d.sales_monthly.map((m) => ({ label: monthLabel(m.m), value: Number(m.sales), tip: `${m.m} · ${eur(m.revenue)}` }))} height={110} every={2} />
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 18 }}>
        <header><h2>Limpeza</h2></header>
        <div className="body">
          <div className="mini-stats">
            <div><span>Decisão</span><b style={{ fontSize: 16 }}>{i.decision ? DECISION[i.decision] ?? i.decision : '—'}</b><small>{i.protected ? 'protegido por ti' : ''}</small></div>
            <div><span>Pontuação</span><b>{i.score ?? '—'}</b><small>receita esperada {eur(i.expected_revenue ?? 0, 2)} / 4 meses</small></div>
            <div><span>Renovação</span><b style={{ fontSize: 16 }}>{i.auto_renew ? 'Ligada' : 'Desligada'}</b><small>{i.ending_at ? `${i.auto_renew ? 'renova' : 'sai'} a ${new Date(i.ending_at).toLocaleDateString('pt-PT')}` : ''}</small></div>
          </div>
          {i.reason && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>{i.reason}</p>}
        </div>
      </section>

      {d.recent_sales.length > 0 && (
        <section className="panel" style={{ marginTop: 18 }}>
          <header><h2>Últimas vendas</h2></header>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Data</th><th>Qtd.</th><th>Valor</th></tr></thead>
              <tbody>{d.recent_sales.map((s, k) => <tr key={k}><td>{new Date(s.at).toLocaleString('pt-PT', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Lisbon' })}</td><td className="n">{s.qty}</td><td className="n">{eur(s.amount, 2)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}
