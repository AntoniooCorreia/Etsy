import { db } from '@/lib/db'
import { currentAlura } from '@/lib/alura'
import { creditsText } from '@/lib/alura-shared'
import { wasPublished } from '@/lib/listings'
import { categoryLabel } from '@/lib/taxonomy'
import { num } from '../charts'

export const dynamic = 'force-dynamic'

/** Primeiro dia do plano Basic do Alura: os créditos de antes são de outro plano. */
const BASIC_SINCE = '2026-12-24'

/**
 * Registo por produto (regras de 17/12/2026, auditoria do Muse 21/12/2026):
 * data, nicho, tipo, preço, fonte dos números da procura e créditos gastos, categoria,
 * e views / favoritos / vendas a 7 e a 14 dias. Fonte: vista shop.product_log_v.
 * Onde não houve fonte fica "sem fonte registada"; nada é inventado.
 */
type Row = {
  published_on: string
  short_name: string
  slug: string
  etsy_listing_id: number | null
  status: string
  niche: string | null
  product_type: string | null
  price: number | null
  demand_source: string
  demand_keyword: string | null
  demand_searches: number | null
  demand_listings: number | null
  credits_spent: number | null
  category_id: number | null
  category_ok: boolean | null
  views_d7: number | null
  favs_d7: number | null
  sales_d7: number | null
  views_d14: number | null
  favs_d14: number | null
  sales_d14: number | null
  views_now: number | null
  favs_now: number | null
  sales_now: number | null
  age_days: number
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
/** null = ainda não chegou ao dia (ou sem leitura do Etsy nesse dia). */
const cell = (v: number | null, due: boolean) => (v === null || v === undefined ? (due ? 's/ dados' : '—') : num(Number(v)))

export default async function Registo() {
  const [{ data, error }, alura] = await Promise.all([
    db().from('product_log_v').select('*').order('published_on', { ascending: false }).order('slug'),
    currentAlura().catch(() => null),
  ])
  const rows = (data ?? []) as Row[]
  const noSource = rows.filter((r) => r.demand_source === 'sem fonte registada').length
  const credits = rows.reduce((a, r) => a + Number(r.credits_spent ?? 0), 0)
  const basic = rows.filter((r) => r.published_on >= BASIC_SINCE).reduce((a, r) => a + Number(r.credits_spent ?? 0), 0)
  const reading = alura?.reading.observed_at.startsWith('2026-12') ? alura.reading : null
  const d7 = rows.filter((r) => r.age_days >= 7)
  const d14 = rows.filter((r) => r.age_days >= 14)
  const sum = (xs: Row[], k: keyof Row) => xs.reduce((a, r) => a + Number(r[k] ?? 0), 0)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Registo por produto</h1>
          <p>Cada produto publicado pelo motor: fonte dos números da procura, créditos gastos, categoria e resultados a 7 e 14 dias.</p>
        </div>
      </div>
      {error && <p className="bad-text">Não consegui ler o registo: {error.message}</p>}
      <div className="kpis">
        <div className="kpi"><span>Produtos no registo</span><b>{num(rows.length)}</b><small>{noSource} sem fonte registada</small></div>
        <div className="kpi"><span>Créditos registados</span><b>{num(credits)}</b><small>{reading ? `${num(basic)} dos ${creditsText(reading.used)} gastos no plano Basic. Os outros ${creditsText(reading.used - basic)} foram em candidatos sem produto e pesquisas gerais, ou não se sabe em que produto (24 e 25/12).` : 'ligados a um produto.'} Contas por ronda em pesquisa/creditos.md</small></div>
        <div className="kpi"><span>Aos 7 dias ({d7.length})</span><b>{num(sum(d7, 'views_d7'))} views</b><small>{num(sum(d7, 'favs_d7'))} fav. · {num(sum(d7, 'sales_d7'))} vendas</small></div>
        <div className="kpi"><span>Aos 14 dias ({d14.length})</span><b>{num(sum(d14, 'views_d14'))} views</b><small>{num(sum(d14, 'favs_d14'))} fav. · {num(sum(d14, 'sales_d14'))} vendas</small></div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Publicado</th><th>Produto</th><th>Preço</th><th>Fonte da procura</th><th>Pesq./mês</th><th>Anúncios</th><th>Créditos</th><th>Categoria</th>
              <th>Views 7d</th><th>Fav. 7d</th><th>Vendas 7d</th><th>Views 14d</th><th>Fav. 14d</th><th>Vendas 14d</th><th>Views hoje</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug}>
                <td>{wasPublished(r.status) ? <>{fmtDay(r.published_on)}<small>{Math.max(0, r.age_days)} d</small></> : <>por publicar<small>previsto {fmtDay(r.published_on)}</small></>}</td>
                <td>{r.short_name}<small>{[r.niche, r.product_type].filter(Boolean).join(' · ')}{r.etsy_listing_id ? ` · ${r.etsy_listing_id}` : ''}</small></td>
                <td className="n">{r.price != null ? `€${Number(r.price).toFixed(2)}` : '—'}</td>
                <td style={{ maxWidth: 320 }}>
                  {r.demand_source === 'sem fonte registada' ? <span className="bad-text">sem fonte registada</span> : r.demand_source}
                  {r.demand_keyword ? <small>“{r.demand_keyword}”</small> : null}
                </td>
                <td className="n">{r.demand_searches != null ? num(r.demand_searches) : '—'}</td>
                <td className="n">{r.demand_listings != null ? num(r.demand_listings) : '—'}</td>
                <td className="n">{r.credits_spent != null ? num(Number(r.credits_spent)) : '—'}</td>
                <td>{categoryLabel(r.category_id)}<small>{r.category_ok === true ? 'validada antes de publicar' : r.category_ok === false ? 'não bate certo' : 'não validada'}</small></td>
                <td className="n">{cell(r.views_d7, r.age_days >= 7)}</td>
                <td className="n">{cell(r.favs_d7, r.age_days >= 7)}</td>
                <td className="n">{cell(r.sales_d7, r.age_days >= 7)}</td>
                <td className="n">{cell(r.views_d14, r.age_days >= 14)}</td>
                <td className="n">{cell(r.favs_d14, r.age_days >= 14)}</td>
                <td className="n">{cell(r.sales_d14, r.age_days >= 14)}</td>
                <td className="n">{r.views_now != null ? num(r.views_now) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 14, fontSize: 12 }}>
        “—” = o produto ainda não chegou a esse dia. “s/ dados” = chegou, mas não há leitura do Etsy guardada até essa data.
        Views e favoritos vêm da leitura diária do Etsy (shop.inventory_views); vendas de shop.sales.
      </p>
    </>
  )
}
