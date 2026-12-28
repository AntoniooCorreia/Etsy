import Link from 'next/link'
import { LiveRefresh } from './live'
import { defaultTaxonomy, etsyStatus } from '@/lib/etsy'
import { getOverview } from '@/lib/dash'
import { totals, windows } from '@/lib/kpis'
import { getOrders } from '@/lib/kpis-live'
import { todayLisbon } from '@/lib/plan'
import { daysBetween, driveThumb, listListingSummaries, publishedDates, type ListingStatus } from '@/lib/listings'
import { sendAllReady, syncNow } from './actions'
import { Badge, Flash } from './ui'
import { Submit } from './submit'
import { Bars, Delta, dayLabel, monthLabel, num, eur } from './charts'

export const maxDuration = 300

const GROUP_LABEL = { novos: 'Novos (motor, dez 2026)', outros_recentes: 'Outros com < 30 dias', antigos: 'Catálogo antigo' } as const
const DECISION_LABEL: Record<string, string> = { cut: 'a cortar', watch: 'a vigiar', keep: 'a manter', protected: 'protegido', new: 'novo' }

export default async function Overview({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { ok, error } = await searchParams
  const [d, all, etsy, tax, orders, dates] = await Promise.all([getOverview(), listListingSummaries(), etsyStatus(), defaultTaxonomy(), getOrders(), publishedDates()])
  const today = todayLisbon()
  const n = (s: ListingStatus) => all.filter((l) => l.status === s).length
  const ready = n('ready')
  const setupDone = etsy.configured && etsy.connected && !!tax

  const k = d.kpis
  const s = d.shop
  // Receita e vendas a 30 dias: encomendas do Etsy, com descontos (o d.kpis soma o preço de tabela)
  const w = windows(new Date())
  const last30 = totals(orders.orders, w.last30)
  const before30 = totals(orders.orders, w.before30)
  const fromEtsy = orders.source === 'etsy'
  const ordersNote = `${w.last30.label} · ${fromEtsy ? 'Etsy, após descontos' : 'preço de tabela, sem descontos'}`
  const novos = d.groups.find((g) => g.grp === 'novos')
  // publicados depois da última leitura do Etsy: ainda não estão na contagem dos novos
  const unread = Math.max(0, n('active') - (novos?.n ?? 0))
  const antigos = d.groups.find((g) => g.grp === 'antigos')
  const p = d.prune
  const pruneTotal = p.cut + p.watch + p.keep + p.protected + p.new || 1
  const pruneParts = [
    { key: 'keep', label: 'A manter', n: p.keep, color: 'var(--p-green)' },
    { key: 'new', label: 'Novos', n: p.new, color: 'var(--p-teal)' },
    { key: 'protected', label: 'Protegidos', n: p.protected, color: '#5b7fa6' },
    { key: 'watch', label: 'A vigiar', n: p.watch, color: 'var(--p-amber)' },
    { key: 'cut', label: 'A cortar', n: p.cut, color: 'var(--p-red)' },
  ].filter((x) => x.n > 0)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Visão geral</h1>
          <p>Vendas, tráfego e o estado dos anúncios da loja. Dados do Etsy lidos todos os dias às 06:10 (só leitura){s.synced_at ? ` (último: ${new Date(s.synced_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' })})` : ''}.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
        <form action={syncNow}>
          <Submit className="btn" pending="A ler o Etsy…">Atualizar dados agora</Submit>
        </form>
        <form action={sendAllReady}>
          <Submit className="btn primary" disabled={!ready || !setupDone} pending={`A enviar ${ready}… (~15 s cada)`}>
            Enviar já {ready || ''}
          </Submit>
        </form>
        </div>
      </div>

      <Flash ok={ok} error={error} />
      {(() => {
        const lisbon = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' })
        if (!s.synced_at || lisbon(new Date(s.synced_at)) === lisbon(new Date())) return null
        return (
          <div className="alert info">
            Os números abaixo são de {new Date(s.synced_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' })}, não de hoje. Carrega em &quot;Atualizar dados agora&quot;.
          </div>
        )
      })()}
      <LiveRefresh active={all.some((l) => l.status === 'sending')} />
      {!setupDone && (
        <div className="alert info">
          Falta ligar o Etsy ou escolher a categoria. <Link href="/admin/definicoes">Abrir definições</Link>
        </div>
      )}

      <div className="kpis five">
        <div className="kpi"><span>Receita 30 dias</span><b>{eur(last30.revenue)}</b><Delta now={last30.revenue} before={before30.revenue} /> <small>{ordersNote}</small></div>
        <div className="kpi"><span>{fromEtsy ? 'Encomendas' : 'Artigos vendidos'} 30 dias</span><b>{num(last30.orders)}</b><Delta now={last30.orders} before={before30.orders} /> <small>{w.last30.label}</small></div>
        <div className="kpi"><span>Views 7 dias</span><b>{num(s.views_7d)}</b><small>{num(s.views)} em toda a vida</small></div>
        <div className="kpi"><span>Favoritos 7 dias</span><b>{num(s.favs_7d)}</b><small>{num(s.favorers)} no total</small></div>
        <Link className="kpi" href="/admin/limpeza"><span>Anúncios ativos</span><b>{num(s.active)}</b><small>{num(p.renew_off)} com renovação desligada</small></Link>
      </div>

      <div className="grid-eq">
        <section className="panel">
          <header><h2>Receita por mês (preço de tabela)</h2><span className="muted">sem descontos · 12 meses: {eur(k.revenue_365)} · {num(k.sales_365)} vendas</span></header>
          <div className="body">
            <Bars data={d.monthly.map((m) => ({ label: monthLabel(m.m), value: Number(m.revenue), tip: `${m.m} · ${m.sales} vendas` }))} format={(v) => eur(v)} every={3} />
          </div>
        </section>
        <section className="panel">
          <header><h2>Vendas por dia</h2><span className="muted">últimos 90 dias</span></header>
          <div className="body">
            <Bars data={d.daily.map((x) => ({ label: dayLabel(x.d), value: Number(x.sales), tip: `${dayLabel(x.d)} · ${eur(x.revenue)}` }))} every={15} />
          </div>
        </section>
      </div>

      <div className="grid-eq">
        <section className="panel">
          <header><h2>Views por dia (loja toda)</h2><span className="muted">desde {d.views_daily[0] ? dayLabel(d.views_daily[0].d) : '—'}</span></header>
          <div className="body">
            <Bars data={d.views_daily.map((x) => ({ label: dayLabel(x.d), value: x.views, tip: `${dayLabel(x.d)} · ${x.favs} fav.` }))} empty="O histórico diário começou a 9 dez; enche-se sozinho." />
          </div>
        </section>
        <section className="panel">
          <header><h2>Limpeza da loja</h2><Link href="/admin/limpeza" className="muted">Abrir →</Link></header>
          <div className="body">
            <div className="prune-bar">
              {pruneParts.map((x) => <i key={x.key} style={{ width: `${(x.n / pruneTotal) * 100}%`, background: x.color }} title={`${x.label}: ${x.n}`} />)}
            </div>
            <div className="legend">
              {pruneParts.map((x) => <span key={x.key}><i style={{ background: x.color }} />{x.label}: <b>{x.n}</b></span>)}
            </div>
            <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>{num(p.renew_off)} anúncios já têm a renovação desligada: saem sozinhos no fim do período pago.</p>
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 18 }}>
        <header><h2>Produtos novos vs catálogo antigo</h2><span className="muted">anúncios ativos</span></header>
        <div className="table-wrap">
          <table className="table cards">
            <thead><tr><th>Grupo</th><th>Anúncios</th><th>Idade média</th><th>Views/dia (média)</th><th>Views/dia (mediana)</th><th>Sem views</th><th>Fav. por anúncio</th><th>Vendas</th><th>Receita</th></tr></thead>
            <tbody>
              {d.groups.map((g) => (
                <tr key={g.grp}>
                  <td className="full"><b>{GROUP_LABEL[g.grp]}</b></td>
                  <td className="n" data-label="Anúncios">{num(g.n)}</td>
                  <td className="n" data-label="Idade média">{num(g.age_avg)} d</td>
                  <td className="n" data-label="Views/dia (média)">{g.views_per_day}</td>
                  <td className="n" data-label="Views/dia (mediana)">{g.median_views_per_day}</td>
                  <td className="n" data-label="Sem views">{num(g.zero_views)}</td>
                  <td className="n" data-label="Fav. por anúncio">{g.favs_avg}</td>
                  <td className="n" data-label="Vendas">{num(g.sales)}</td>
                  <td className="n" data-label="Receita">{eur(g.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {novos && antigos && (
          <div className="body">
            <div className="verdict">
              Os {novos.n} produtos novos têm em média {novos.views_per_day} views/dia ({novos.zero_views} ainda sem nenhuma view) contra {antigos.views_per_day} no catálogo antigo.
              {novos.sales ? ` Já venderam ${novos.sales} (${eur(novos.revenue)}).` : ' Ainda sem vendas.'} Anúncios novos no Etsy costumam precisar de 2–4 semanas para ganhar tração.
              {unread > 0 && ` Falta contar ${unread} publicado(s) depois da última leitura do Etsy: carrega em «Atualizar dados agora» ou espera pela leitura das 06:10.`}
            </div>
          </div>
        )}
      </section>

      <section className="panel" style={{ marginTop: 18 }}>
        <header><h2>Os nossos anúncios (motor)</h2><Link href="/admin/anuncios" className="muted">Ver todos →</Link></header>
        {d.ours.length ? (
          <div className="table-wrap first-10">
            <table className="table cards">
              <thead><tr><th /><th>Anúncio</th><th>Idade</th><th>Views</th><th>Views 7 d</th><th>Fav.</th><th>Vendas</th><th>Receita</th><th>Estado</th></tr></thead>
              <tbody>
                {d.ours.map((o) => (
                  <tr key={o.id}>
                    <td className="thumb">{o.cover ? <img src={driveThumb(o.cover, 120)} alt="" loading="lazy" /> : null}</td>
                    <td className="t compact full"><Link href={`/admin/anuncios/${o.id}`}>{o.name}</Link><small>{eur(o.price, 2)}{o.decision ? ` · limpeza: ${DECISION_LABEL[o.decision] ?? o.decision}` : ''}</small></td>
                    <td className="n" data-label="Idade">{Math.max(0, daysBetween(dates.get(o.id) ?? o.created_at.slice(0, 10), today))} d</td>
                    <td className="n" data-label="Views">{num(o.views)}</td>
                    <td className="n" data-label="Views 7 d">{num(o.views_7d)}</td>
                    <td className="n" data-label="Fav.">{num(o.favorers)}</td>
                    <td className="n" data-label="Vendas">{num(o.sales)}</td>
                    <td className="n" data-label="Receita">{eur(o.revenue)}</td>
                    <td className="full"><Badge status={o.status as ListingStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {d.ours.length > 10 && <label className="more"><input type="checkbox" /> Mostrar os {d.ours.length} (estão os 10 mais recentes)</label>}
          </div>
        ) : (
          <div className="empty-state">Ainda não há anúncios do motor no Etsy.</div>
        )}
      </section>

      <section className="panel" style={{ marginTop: 18 }}>
        <header><h2>Top 10 por receita (90 dias)</h2><span className="muted">preço de tabela, sem descontos</span></header>
        <div className="table-wrap">
          <table className="table cards">
            <thead><tr><th>Anúncio</th><th>Vendas 90 d</th><th>Receita 90 d</th><th>Vendas (sempre)</th><th>Receita (sempre)</th><th>Views</th><th>Fav.</th></tr></thead>
            <tbody>
              {d.top.map((t) => (
                <tr key={t.listing_id}>
                  <td className="t full"><Link href={`/admin/etsy/${t.listing_id}`}>{t.title}</Link></td>
                  <td className="n" data-label="Vendas 90 d">{num(t.sales_90)}</td>
                  <td className="n" data-label="Receita 90 d">{eur(t.revenue_90)}</td>
                  <td className="n" data-label="Vendas (sempre)">{num(t.sales)}</td>
                  <td className="n" data-label="Receita (sempre)">{eur(t.revenue)}</td>
                  <td className="n" data-label="Views">{num(t.views)}</td>
                  <td className="n" data-label="Fav.">{num(t.favorers)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="kpis" style={{ marginTop: 18 }}>
        <Link className="kpi sm" href="/admin/anuncios?estado=ready"><span>Na fila do motor</span><b>{ready}</b><small>prontos a enviar</small></Link>
        <Link className="kpi sm" href="/admin/anuncios?estado=draft"><span>Rascunhos</span><b>{n('draft')}</b><small>no Etsy</small></Link>
        <Link className="kpi sm" href="/admin/anuncios?estado=active"><span>Publicados</span><b>{n('active')}</b><small>pelo motor</small></Link>
        <Link className="kpi sm" href="/admin/anuncios?estado=failed"><span>Com erro</span><b>{n('failed')}</b><small>precisam de atenção</small></Link>
      </div>
    </>
  )
}
