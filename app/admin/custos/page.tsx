import { getCosts, LISTING_FEE_USD, TRANSACTION_RATE } from '@/lib/costs'
import { wasPublished } from '@/lib/listings'
import { getMonthlyPnl } from '@/lib/pnl'
import { num } from '../charts'
import { GeminiCalls } from '../office/gemini/parts'
import { Pnl } from './pnl'

const usd = (n: number) => `$${n.toFixed(2)}`
const eur = (n: number) => `€${n.toFixed(2)}`
const fmtDay = (d: string | null) =>
  d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—'

export default async function Custos() {
  const [{ rows, error, missing }, month] = await Promise.all([getCosts(), getMonthlyPnl()])
  const published = rows.filter((r) => r.listing_fees_usd > 0)
  const fees = rows.reduce((a, r) => a + r.listing_fees_usd, 0)
  const tx = rows.reduce((a, r) => a + r.transaction_fees_eur, 0)
  const rev = rows.reduce((a, r) => a + r.revenue_eur, 0)
  const sales = rows.reduce((a, r) => a + r.sales, 0)
  const views = rows.reduce((a, r) => a + r.views, 0)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Custos</h1>
          <p>Resultado do mês e taxas acumuladas de cada produto publicado pelo motor (desde o primeiro lote, 9 dez).</p>
        </div>
      </div>
      <Pnl {...month} />
      {error && <p className="bad-text">Não consegui ler o registo: {error}</p>}
      {missing.length > 0 && (
        <div className="alert info">
          {missing.length} anúncio(s) ativo(s) do motor não estão no registo e por isso não contam aqui: {missing.join(', ')}.
        </div>
      )}
      <div className="kpis">
        <div className="kpi"><span>Taxas de anúncio</span><b>{usd(fees)}</b><small>{published.length} produtos publicados</small></div>
        <div className="kpi"><span>Comissão de venda</span><b>{eur(tx)}</b><small>{(TRANSACTION_RATE * 100).toFixed(1)}% de {eur(rev)} vendidos</small></div>
        <div className="kpi"><span>Vendas</span><b>{num(sales)}</b><small>{num(views)} views no total</small></div>
        <div className="kpi"><span>Custo por venda</span><b>{sales ? usd(fees / sales) : '—'}</b><small>taxas de anúncio ÷ vendas</small></div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Produto</th><th>Publicado</th><th>Dias</th><th>Renovações</th><th>Vendas</th><th>Vendido</th><th>Taxas de anúncio</th><th>Comissão</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug}>
                <td>{r.short_name}<small>{r.status}{r.etsy_listing_id ? ` · ${r.etsy_listing_id}` : ''}</small></td>
                <td>{wasPublished(r.status) ? fmtDay(r.published_on) : <>por publicar{r.published_on && <small>previsto {fmtDay(r.published_on)}</small>}</>}</td>
                <td className="n">{r.listing_fees_usd ? r.age_days : '—'}</td>
                <td className="n">{r.renewals}</td>
                <td className="n">{r.sales}</td>
                <td className="n">{eur(r.revenue_eur)}</td>
                <td className="n">{usd(r.listing_fees_usd)}</td>
                <td className="n">{eur(r.transaction_fees_eur)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td><b>Total</b></td><td /><td /><td />
              <td className="n"><b>{num(sales)}</b></td><td className="n"><b>{eur(rev)}</b></td><td className="n"><b>{usd(fees)}</b></td><td className="n"><b>{eur(tx)}</b></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 14, fontSize: 12 }}>
        Como se calcula: {usd(LISTING_FEE_USD)} ao publicar, mais {usd(LISTING_FEE_USD)} a cada renovação automática (de 4 em 4 meses) e por cada unidade vendida.
        Comissão de venda = {(TRANSACTION_RATE * 100).toFixed(1)}% do valor em shop.sales. O processamento de pagamento e os anúncios pagos do Etsy não entram aqui.
        Produtos em rascunho ou na fila não têm custo.
      </p>
      <section className="panel" style={{ marginTop: 22 }}>
        <header><h2>Chamadas ao Gemini (nível grátis)</h2></header>
        <div className="body"><GeminiCalls limit={20} /></div>
      </section>
    </>
  )
}
