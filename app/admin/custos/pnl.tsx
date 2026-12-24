import type { MonthlyPnl } from '@/lib/pnl'

const eur = (n: number) => `${n.toFixed(2).replace('.', ',').replace('-', '−')} €`
const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const time = (d: string) => new Date(d).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })

/** Mini P&L do mês. As taxas do Etsy aparecem à parte: já saíram do saldo antes da transferência. */
export function Pnl({ pnl, error }: { pnl: MonthlyPnl | null; error?: string }) {
  if (!pnl) return <p className={error ? 'bad-text' : 'muted'}>{error ? `Não consegui ler o P&L: ${error}` : 'P&L à espera da primeira leitura do Etsy Payments.'}</p>
  const month = new Date(`${pnl.month}T12:00:00Z`).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return (
    <section className="panel" style={{ marginBottom: 22 }}>
      <header><h2>Resultado de {month}</h2></header>
      <div className="body">
        <div className="kpis">
          <div className="kpi sm"><span>Transferido para o banco</span><b>{eur(pnl.transferred_eur)}</b><small>{pnl.transfers.map((t) => `${eur(t.eur)} a ${day(t.at)}`).join(' · ') || 'nenhuma transferência este mês'}</small></div>
          <div className="kpi sm"><span>Gastos do mês</span><b>{eur(pnl.costs_eur)}</b><small>pagos fora do Etsy</small></div>
          <div className="kpi sm"><span>Resultado</span><b>{eur(pnl.result_eur)}</b><small>{pnl.to_break_even_eur > 0 ? `faltam ${eur(pnl.to_break_even_eur)} para o break-even` : 'break-even atingido'}</small></div>
          <div className="kpi sm"><span>Saldo por transferir</span><b>{eur(pnl.balance_eur)}</b><small>{pnl.ledger_read_at ? `lido a ${time(pnl.ledger_read_at)}` : 'hora de leitura desconhecida'}; não conta no resultado</small></div>
        </div>
        <div className="table-wrap">
          <table className="table cards">
            <thead><tr><th>Gasto</th><th>Valor</th><th>Em euros</th><th>Renova</th><th>Fonte</th></tr></thead>
            <tbody>
              {pnl.costs.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}{c.note && <small>{c.note}</small>}</td>
                  <td className="n" data-label="Valor">{c.currency === 'USD' ? `$${c.amount.toFixed(2)}` : eur(c.amount)}</td>
                  <td className="n" data-label="Em euros">{eur(c.eur)}</td>
                  <td data-label="Renova">{c.renews_on ? day(c.renews_on) : '—'}</td>
                  <td data-label="Fonte">{c.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 14, fontSize: 12 }}>
          Já descontado pelo Etsy antes de transferir, com IVA (não se soma aos gastos): anúncios {eur(pnl.etsy_listing_fees_eur)}
          {' '}({pnl.listings_published} publicados, {pnl.listings_renewed} renovados, {pnl.listings_renewed_by_sale} renovados por venda),
          taxas sobre as vendas {eur(pnl.etsy_sale_fees_eur)}, Etsy Ads {eur(pnl.etsy_ads_eur)}.
          {pnl.excluded.length > 0 && ` Fora do P&L por decisão do António: ${pnl.excluded.map((c) => c.name).join(', ')}.`}
        </p>
      </div>
    </section>
  )
}
