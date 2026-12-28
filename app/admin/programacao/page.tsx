import Link from 'next/link'
import { addDays, getWeekPlan, mondayOf, todayLisbon, type PlanItem } from '@/lib/plan'
import { daysBetween, publishedDates, wasPublished } from '@/lib/listings'
import { Badge } from '../ui'
import { num } from '../charts'

const WEEKDAY = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '')
const price = (i: PlanItem) => {
  const lo = i.price_min ?? i.price_max
  const hi = i.price_max ?? i.price_min
  return lo == null ? '—' : hi != null && hi !== lo ? `$${lo}–${hi}` : `$${lo}`
}
// aceita só datas reais (2026-02-31 não passa: o Date normalizava-a para março)
const validDay = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
/** Palavra-chave medida: a primeira entre « » na prova. */
const keyword = (i: PlanItem) => i.evidence?.match(/«([^»]+)»/)?.[1] ?? null

function NicheBar({ v }: { v: number | null }) {
  if (v == null) return <small>Niche Score não medido</small>
  const color = v >= 60 ? 'var(--p-green)' : v >= 45 ? 'var(--p-amber)' : 'var(--p-red)'
  return (
    <div className="scorebar" title={`Niche Score ${v}/100 (ProfitTree)`}>
      <i style={{ width: `${v}%`, background: color }} />
      <b>{v}</b>
    </div>
  )
}

function State({ i, today, publishedOn }: { i: PlanItem; today: string; publishedOn?: string }) {
  if (i.status === 'skipped' && i.note?.startsWith('CORTADO')) return <span className="badge archived" title={i.note}>Cortado (Muse)</span>
  if (i.status === 'skipped') return <span className="badge archived">Saltado</span>
  if (i.status === 'replaced' && !i.listing) return <span className="badge archived">Substituído</span>
  if (i.listing) {
    const age = publishedOn && wasPublished(i.listing.status) ? Math.max(0, daysBetween(publishedOn, today)) : null
    return (
      <>
        <Badge status={i.listing.status} />
        {i.stats && <small>{num(i.stats.views)} views · {i.stats.favorers} fav.{age != null && ` · ${age} d`}</small>}
      </>
    )
  }
  return i.day < today ? <span className="badge failed">Não feito</span> : i.day === today ? <span className="badge sending">Hoje</span> : <span className="badge ready">Planeado</span>
}

export default async function Schedule({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const { semana } = await searchParams
  const today = todayLisbon()
  const week = mondayOf(validDay(semana) ? semana! : today)
  const [{ items, statsError }, dates] = await Promise.all([getWeekPlan(week), publishedDates()])
  const days = Array.from({ length: 7 }, (_, k) => addDays(week, k))
  // produtos trocados ficam no fim do dia, a cinzento, e não contam para o total
  // (uma troca feita pelo lote fica com o anúncio do substituto: essa conta como feita)
  const gone = (i: PlanItem) => i.status === 'skipped' || (i.status === 'replaced' && !i.listing)
  const active = items.filter((i) => !gone(i))
  const made = active.filter((i) => i.listing).length
  const live = active.filter((i) => i.listing?.status === 'active').length
  const views = active.reduce((a, i) => a + (i.stats?.views ?? 0), 0)
  const favs = active.reduce((a, i) => a + (i.stats?.favorers ?? 0), 0)
  const prev = addDays(week, -7)
  const next = addDays(week, 7)
  const isThisWeek = week === mondayOf(today)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Programação de produtos</h1>
          <p>O plano de cada dia e o que se espera de cada produto. Só se fabrica o que o Muse aprovou e registou, produto a produto; o painel é um espelho desse registo.</p>
        </div>
        <div className="actions">
          <Link className="btn" href={`/admin/programacao?semana=${prev}`}>← Semana anterior</Link>
          {!isThisWeek && <Link className="btn" href="/admin/programacao">Esta semana</Link>}
          <Link className="btn" href={`/admin/programacao?semana=${next}`}>Semana seguinte →</Link>
        </div>
      </div>

      {statsError && <div className="alert info">Não consegui ler as views do Etsy agora ({statsError}). O plano está completo, só faltam os números reais.</div>}

      <div className="kpis">
        <div className="kpi"><span>Semana</span><b style={{ fontSize: 22 }}>{fmtDay(week)} – {fmtDay(addDays(week, 6))}</b><small>{isThisWeek ? 'esta semana' : items.length ? 'com plano' : 'sem plano'}</small></div>
        <div className="kpi"><span>Planeados</span><b>{active.length}</b><small>{made} já feitos</small></div>
        <div className="kpi"><span>Publicados</span><b>{live}</b><small>ativos no Etsy</small></div>
        <div className="kpi"><span>Views dos feitos</span><b>{num(views)}</b><small>{favs} favoritos</small></div>
      </div>

      {!items.length ? (
        <section className="panel">
          <div className="empty-state">
            {week > mondayOf(today)
              ? 'Esta semana ainda não foi planeada. A pesquisa de segunda-feira (00:13) escolhe os produtos e eles aparecem aqui.'
              : 'Não há plano guardado para esta semana.'}
          </div>
        </section>
      ) : (
        days.map((d, k) => {
          const rows = items.filter((i) => i.day === d).sort((a, b) => Number(gone(a)) - Number(gone(b)) || a.position - b.position)
          const live = rows.filter((r) => !gone(r))
          return (
            <section key={d} className={`panel day-panel ${d === today ? 'today' : ''}`}>
              <header>
                <h2>{WEEKDAY[k]}, {fmtDay(d)} {d === today && <span className="badge sending" style={{ marginLeft: 6 }}>Hoje</span>}</h2>
                <span className="muted">{live.length ? `${live.filter((r) => r.listing).length}/${live.length} feitos` : rows.length ? 'tudo trocado ou saltado' : 'nada planeado'}</span>
              </header>
              {rows.length > 0 && (
                <div className="table-wrap">
                  <table className="table cards">
                    <thead>
                      <tr><th>#</th><th>Produto</th><th>Preço</th><th>Nicho</th><th>Procura</th><th>Esperado</th><th>Estado</th></tr>
                    </thead>
                    <tbody>
                      {rows.map((i) => (
                        <tr key={i.id} className={gone(i) ? 'row-gone' : ''}>
                          <td className="n pos">{i.position}</td>
                          <td className="t compact full">
                            {i.listing ? <Link href={`/admin/anuncios/${i.listing.id}`}>{i.name}</Link> : <b>{i.name}</b>}
                            <small>{i.format ?? 'formato por definir'}{i.listing ? ` · ${i.status === 'replaced' ? 'trocado por' : 'feito'}: ${i.listing.short_name || i.listing.title.split(',')[0]}` : ''}</small>
                            {i.note && <small>Nota: {i.note}</small>}
                            {i.evidence && <small>{i.evidence}</small>}
                          </td>
                          <td className="n" data-label="Preço">{price(i)}</td>
                          <td data-label="Nicho">{keyword(i) && <div>{keyword(i)}</div>}<NicheBar v={i.niche_score} />{i.note?.includes('FONTE ANTIGA') && <small className="bad-text">fonte antiga</small>}</td>
                          <td className="n full wide-list" data-label="Procura">
                            {i.searches_month == null && i.niche_sales_month == null && i.competitors == null ? <span className="muted">—</span> : null}
                            {i.searches_month != null && <div>{num(i.searches_month)} <small style={{ display: 'inline' }}>pesq./mês</small></div>}
                            {i.niche_sales_month != null && <div>{num(i.niche_sales_month)} <small style={{ display: 'inline' }}>vendas/mês</small></div>}
                            {i.competitors != null && <div>{num(i.competitors)} <small style={{ display: 'inline' }}>concorrentes</small></div>}
                          </td>
                          <td className="t compact full" data-label="Esperado" style={{ minWidth: 180 }}>
                            {i.score != null && <b>Pontuação {i.score}/100</b>}
                            {(i.expected_views_30d != null || i.expected_sales_30d != null) && (
                              <small>30 dias: {num(i.expected_views_30d)} views · {i.expected_sales_30d ?? '—'} vendas</small>
                            )}
                            {i.listing?.expectation ? <small>{i.listing.expectation}</small> : i.score == null && i.expected_views_30d == null && i.expected_sales_30d == null ? <small>sem estimativa: os anúncios novos ainda têm poucas vendas para prever</small> : null}
                          </td>
                          <td className="full"><State i={i} today={today} publishedOn={i.listing ? dates.get(i.listing.id) : undefined} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )
        })
      )}
      <p className="muted" style={{ fontSize: 12.5, marginTop: 14 }}>
        Nicho = palavra-chave medida e Niche Score do ProfitTree (0–100, mais alto é melhor), quando foi medido. Fonte antiga = dados com mais de 30 dias à data programada. Procura = pesquisas por mês, vendas por mês no nicho e n.º de anúncios concorrentes, da pesquisa semanal; &quot;—&quot; quando não foram medidos.
      </p>
    </>
  )
}
