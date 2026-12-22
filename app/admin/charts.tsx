/**
 * Gráfico de barras simples (uma série), feito em HTML/CSS: sem bibliotecas, renderizado no servidor.
 * Passa o rato (ou toca) numa barra para ver o valor.
 */
export function Bars({
  data,
  height = 140,
  format = (n: number) => String(n),
  every,
  empty = 'Ainda sem dados.',
}: {
  data: { label: string; value: number; tip?: string }[]
  height?: number
  format?: (n: number) => string
  /** mostra o rótulo do eixo a cada N barras (por defeito ~6 rótulos) */
  every?: number
  empty?: string
}) {
  if (!data.length) return <div className="empty-state">{empty}</div>
  const max = Math.max(...data.map((d) => d.value), 0)
  const last = data.length - 1
  const step = every ?? Math.max(1, Math.ceil(data.length / 6))
  return (
    <div className="bars" role="img" aria-label={`Máximo ${format(max)}`}>
      <div className="bars-max">{format(max)}</div>
      <div className="bars-plot" style={{ height }}>
        {data.map((d, i) => (
          <div key={i} className="bar" tabIndex={-1} data-tip={`${d.tip ?? d.label}: ${format(d.value)}`}>
            <i style={{ height: max ? `${Math.max(d.value ? 2 : 0, (d.value / max) * 100)}%` : 0 }} />
          </div>
        ))}
      </div>
      <div className="bars-axis">
        {data.map((d, i) => <span key={i}>{i === last || (i % step === 0 && last - i >= step / 2) ? d.label : ''}</span>)}
      </div>
    </div>
  )
}

/** Número grande com variação face ao período anterior. */
export function Delta({ now, before }: { now: number; before: number }) {
  if (!before && !now) return null
  if (!before) return <em className="delta up">novo</em>
  const pct = Math.round(((now - before) / before) * 100)
  const cls = pct > 0 ? 'up' : pct < 0 ? 'down' : ''
  return <em className={`delta ${cls}`}>{pct > 0 ? '▲' : pct < 0 ? '▼' : '='} {Math.abs(pct)}% vs 30 d antes</em>
}

/** A loja vende em euros (moeda da loja no Etsy). */
export const eur = (n: number, d = 0) => Number(n ?? 0).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d })
export const num = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('pt-PT'))
export const monthLabel = (m: string) => {
  const [y, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString('pt-PT', { month: 'short', timeZone: 'UTC' }).replace('.', '') + (mm === 1 ? ` ${String(y).slice(2)}` : '')
}
export const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '')
