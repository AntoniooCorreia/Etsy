'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { dayMonth, growth, monthName, type Board, type Metric, type MotorProduct, type OrderLine } from '@/lib/kpis'

type View = 'receita' | 'vendas' | 'dias30' | 'meses' | 'produtos'
type Key = 'revenue' | 'orders'

const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`
const at = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' }) : 'data desconhecida'
const pct = (n: number | null) => (n === null ? 'sem base para %' : `${n > 0 ? '▲ +' : n < 0 ? '▼ ' : '= '}${n}%`)
const none = <em className="chalk-none">indisponível</em>

/** Quadro de giz com os KPIs da loja. Cada bloco abre o detalhe por baixo, dentro do quadro. `head` e `children` são a parte ao vivo. */
export function KpiBoard({ board: b, fontClass = '', head, children }: { board: Board; fontClass?: string; head?: React.ReactNode; children?: React.ReactNode }) {
  const [view, setView] = useState<View | null>(null)
  const [product, setProduct] = useState<string | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  // o detalhe abre por baixo dos blocos: leva lá o foco e, se estiver fora do ecrã (telemóvel), a página também
  useEffect(() => {
    if (!view || !detail.current) return
    detail.current.focus({ preventScroll: true })
    const top = detail.current.getBoundingClientRect().top
    if (top < 0 || top > window.innerHeight * 0.7) detail.current.scrollIntoView({ block: 'start' })
  }, [view, product])
  const close = () => { setView(null); setProduct(null); opener.current?.focus() }
  const etsy = b.source === 'etsy'
  const unit = etsy ? 'encomendas' : 'artigos'
  const source = etsy ? `Fonte: encomendas do Etsy (API), lidas ${at(b.readAt)}` : `Fonte: cópia diária shop.sales, de ${at(b.readAt)}, preço de tabela sem descontos`
  // na cópia diária, os dados acabam na hora da cópia, não hoje
  const until = etsy ? 'hoje incluído' : `mas só com dados até ${at(b.readAt)}`
  const statsAt = b.products.map((p) => p.statsAt).filter((x): x is string => !!x).sort()[0] ?? null
  const statsSource = `Views e favoritos: Etsy, lidos ${at(statsAt)}`
  const toggle = (v: View, from: HTMLElement) => { opener.current = from; setView(view === v ? null : v); setProduct(null) }
  const card = (v: View, extra = '') => ({ type: 'button' as const, className: `chalk-card ${extra} ${view === v ? 'on' : ''}`, 'aria-expanded': view === v, 'aria-controls': 'chalk-detail', onClick: (e: React.MouseEvent<HTMLElement>) => toggle(v, e.currentTarget) })
  const top = b.products.slice(0, 5)
  const chosen = b.products.find((p) => p.id === product)
  const openProduct = (id: string, from: HTMLElement) => { opener.current = from; setView('produtos'); setProduct(id) }

  return (
    <section id="quadro-kpis" tabIndex={-1} className={`chalkboard ${fontClass}`} aria-label="Quadro de KPIs" onKeyDown={(e) => { if (e.key === 'Escape' && view) close() }}>
      <header>
        <h2>Quadro de KPIs</h2>
        <span>Dias em UTC, como nas estatísticas do Etsy. Carrega num bloco para ver o detalhe.</span>
        {head}
      </header>
      {!etsy && <p className="chalk-warn">Não consegui ler as encomendas do Etsy agora{b.error ? ` (${b.error})` : ''}. Os valores abaixo são o preço de tabela da última cópia, sem descontos, e podem ficar acima da receita real.</p>}

      {b.mismatches > 0 && <p className="chalk-warn">Em {b.mismatches} encomenda(s), preço menos desconto não dá o subtotal do Etsy. Confirma a receita no Etsy antes de a usar.</p>}

      {children}

      {children && <h3>Mês, 30 dias e evolução</h3>}
      <div className="chalk-grid">
        <button {...card('receita')}><MonthCard title="Receita deste mês" k="revenue" b={b} source={source} until={until} /></button>
        <button {...card('vendas')}><MonthCard title={etsy ? 'Vendas deste mês (encomendas)' : 'Artigos vendidos este mês'} k="orders" b={b} source={source} until={until} /></button>
        <button {...card('dias30')}>
          <span className="chalk-title">Últimos 30 dias</span>
          <b className="chalk-big">{eur(b.last30.revenue)}</b>
          <span className="chalk-line">{b.last30.orders} {unit}{etsy ? `, já sem ${eur(b.last30.discount)} de descontos` : ''}</span>
          <span className="chalk-line">Diferença para este mês: {eur(b.last30.revenue - b.thisMonth.revenue)}</span>
          <Foot window={`${b.last30.window.label}, ${until}`} source={source} />
        </button>
        <button {...card('meses', 'wide')}>
          <span className="chalk-title">Evolução mês a mês</span>
          <span className="chalk-pair">
            <Columns b={b} k="revenue" title="Receita (€)" />
            <Columns b={b} k="orders" title={etsy ? 'Encomendas' : 'Artigos'} />
          </span>
          <Foot window={`${monthName(b.monthly[0].key)} – ${monthName(b.monthly.at(-1)!.key)} (tracejado = mês a decorrer)`} source={source} />
        </button>
        <div className={`chalk-card chalk-products ${view === 'produtos' ? 'on' : ''}`}>
          <button type="button" className="chalk-title" aria-expanded={view === 'produtos'} aria-controls="chalk-detail" onClick={(e) => toggle('produtos', e.currentTarget)}>Top produtos do motor</button>
          <table>
            <thead><tr><th>Produto</th><th>Vendas</th><th>Views</th><th>Fav.</th></tr></thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.id}>
                  <td><button type="button" onClick={(e) => openProduct(p.id, e.currentTarget)}>{p.name}</button></td>
                  <td>{p.sales}</td><td>{p.views ?? none}</td><td>{p.favorers ?? none}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!top.length && <span className="chalk-line">Ainda não há produtos do motor publicados.</span>}
          <Foot window="desde a publicação de cada um" source={`${source}. ${statsSource}`} />
        </div>
      </div>

      <div id="chalk-detail" ref={detail} tabIndex={-1} role="region" aria-label="Detalhe do KPI" className="chalk-detail" hidden={!view}>
        {view && <button type="button" className="chalk-close" onClick={close}>Fechar</button>}
        {(view === 'receita' || view === 'vendas') && (
          <>
            <h3>Este mês e o anterior</h3>
            <MonthTable b={b} unit={unit} />
            <h3>{etsy ? 'Encomendas' : 'Vendas'} deste mês</h3>
            <Lines rows={b.ordersThisMonth} etsy={etsy} />
            <Definition etsy={etsy} />
          </>
        )}
        {view === 'dias30' && <Days30 b={b} unit={unit} etsy={etsy} />}
        {view === 'meses' && (
          <>
            <h3>Mês a mês</h3>
            <div className="chalk-scroll"><table className="stack">
              <thead><tr><th>Mês</th><th>{etsy ? 'Encomendas' : 'Artigos'}</th><th>Receita</th><th>Receita vs mês anterior</th></tr></thead>
              <tbody>
                {b.monthly.map((m, i) => (
                  <tr key={m.key}>
                    <td>{monthName(m.key)}{m.partial ? ` (até ${dayMonth(Date.parse(m.window.to) - 1)})` : ''}</td>
                    <td data-label={etsy ? 'Encomendas' : 'Artigos'}>{m.orders}</td><td data-label="Receita">{eur(m.revenue)}</td>
                    <td data-label="Vs mês anterior">{i === 0 ? 'fora do quadro' : `${pct(growth(m.revenue, b.monthly[i - 1].revenue))}${m.partial ? ' (mês incompleto)' : ''}`}</td>
                  </tr>
                )).reverse()}
              </tbody>
            </table></div>
            <Definition etsy={etsy} />
          </>
        )}
        {view === 'produtos' && (chosen
          ? <Product p={chosen} source={source} back={() => setProduct(null)} />
          : (
            <>
              <h3>Todos os produtos do motor ({b.products.length})</h3>
              <p>Só produtos criados pelo motor e publicados. Ordem: vendas, depois views, depois favoritos.</p>
              <div className="chalk-scroll tall"><table className="stack">
                <thead><tr><th>Produto</th><th>Vendas</th><th>Views</th><th>Favoritos</th><th>Views e fav. lidos</th></tr></thead>
                <tbody>
                  {b.products.map((p) => (
                    <tr key={p.id}>
                      <td><button type="button" onClick={() => setProduct(p.id)}>{p.name}</button></td>
                      <td data-label="Vendas">{p.sales}</td><td data-label="Views">{p.views ?? none}</td><td data-label="Favoritos">{p.favorers ?? none}</td><td data-label="Lidos">{p.statsAt ? at(p.statsAt) : 'ainda não lido'}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </>
          ))}
      </div>
    </section>
  )
}

function Foot({ window, source }: { window: string; source: string }) {
  return <span className="chalk-foot"><span>Janela: {window}</span><span>{source}</span></span>
}

function MonthCard({ title, k, b, source, until }: { title: string; k: Key; b: Board; source: string; until: string }) {
  const show = (m: Metric) => (k === 'revenue' ? eur(m.revenue) : String(m.orders))
  return (
    <>
      <span className="chalk-title">{title}</span>
      <b className="chalk-big">{show(b.thisMonth)}</b>
      <span className="chalk-line"><strong>{pct(growth(b.thisMonth[k], b.prevSame[k]))}</strong> vs mesmo período ({b.prevSame.window.label}{b.prevSameCapped ? ', mês inteiro' : ''}): {show(b.prevSame)}</span>
      <span className="chalk-line dim">{pct(growth(b.thisMonth[k], b.prevMonth[k]))} vs mês anterior inteiro ({b.prevMonth.window.label}): {show(b.prevMonth)}. Este mês ainda está incompleto.</span>
      <Foot window={`${b.thisMonth.window.label}, ${until}`} source={source} />
    </>
  )
}

/** Colunas de uma só série. Os valores exatos estão na dica de cada coluna e na tabela do detalhe. */
function Columns({ b, k, title }: { b: Board; k: Key; title: string }) {
  const max = Math.max(...b.monthly.map((m) => m[k]), 1)
  const show = (n: number) => (k === 'revenue' ? eur(n) : String(n))
  const peak = b.monthly.findIndex((m) => m[k] === max)
  return (
    <span className="chalk-chart">
      <span className="chalk-line">{title}</span>
      <span className="chalk-cols">
        {b.monthly.map((m, i) => (
          <span key={m.key} className="chalk-col" title={`${monthName(m.key)}: ${show(m[k])}${m.partial ? ' (mês a decorrer)' : ''}`}>
            {(i === peak || m.partial) && <small>{k === 'revenue' ? Math.round(m[k]) : m[k]}</small>}
            <i className={m.partial ? 'partial' : ''} style={{ height: `${(m[k] / max) * 78}%` }} />
          </span>
        ))}
      </span>
      <span className="chalk-axis">{b.monthly.map((m, i) => <span key={m.key}>{i % 3 === 0 ? monthName(m.key) : ''}</span>)}</span>
    </span>
  )
}

function MonthTable({ b, unit }: { b: Board; unit: string }) {
  const rows: [string, Metric, boolean][] = [
    ['Este mês (incompleto)', b.thisMonth, false],
    [`Mês anterior, mesmo período${b.prevSameCapped ? ' (mês inteiro)' : ''}`, b.prevSame, true],
    ['Mês anterior inteiro', b.prevMonth, true],
  ]
  return (
    <div className="chalk-scroll"><table className="stack">
      <thead><tr><th>Período</th><th>Janela</th><th>{unit === 'artigos' ? 'Artigos' : 'Encomendas'}</th><th>Receita</th><th>Este mês, em comparação</th></tr></thead>
      <tbody>
        {rows.map(([label, m, compare]) => (
          <tr key={label}>
            <td>{label}</td><td data-label="Janela">{m.window.label}</td><td data-label={unit === 'artigos' ? 'Artigos' : 'Encomendas'}>{m.orders}</td><td data-label="Receita">{eur(m.revenue)}</td>
            <td data-label={compare ? 'Este mês' : undefined}>{compare ? `${unit}: ${pct(growth(b.thisMonth.orders, m.orders))} · receita: ${pct(growth(b.thisMonth.revenue, m.revenue))}` : ''}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  )
}

function Days30({ b, unit, etsy }: { b: Board; unit: string; etsy: boolean }) {
  const sum = (r: OrderLine[]) => r.reduce((s, o) => s + o.revenue, 0)
  return (
    <>
      <h3>Porque é que os 30 dias e o mês dão valores diferentes</h3>
      <div className="chalk-scroll"><table>
        <tbody>
          <tr><td>Este mês ({b.thisMonth.window.label})</td><td>{b.thisMonth.orders} {unit}</td><td>{eur(b.thisMonth.revenue)}</td></tr>
          <tr><td>+ do mês anterior, ainda dentro dos 30 dias</td><td>{b.only30.length} {unit}</td><td>{eur(sum(b.only30))}</td></tr>
          {b.onlyMonth.length > 0 && <tr><td>− deste mês, já fora dos 30 dias</td><td>{b.onlyMonth.length} {unit}</td><td>{eur(sum(b.onlyMonth))}</td></tr>}
          <tr><td>= Últimos 30 dias ({b.last30.window.label})</td><td>{b.last30.orders} {unit}</td><td>{eur(b.last30.revenue)}</td></tr>
        </tbody>
      </table></div>
      {b.only30.length > 0 && <><h3>As que só contam nos 30 dias</h3><Lines rows={b.only30} etsy={etsy} /></>}
      {b.onlyMonth.length > 0 && <><h3>As que só contam neste mês</h3><Lines rows={b.onlyMonth} etsy={etsy} /></>}
      <Definition etsy={etsy} />
    </>
  )
}

function Lines({ rows, etsy }: { rows: OrderLine[]; etsy: boolean }) {
  if (!rows.length) return <p>Nenhuma.</p>
  return (
    <div className="chalk-scroll tall"><table className="stack">
      <thead><tr><th>Dia (UTC)</th><th>Produto</th>{etsy && <th>Desconto</th>}<th>Valor</th></tr></thead>
      <tbody>
        {rows.map((o) => (
          <tr key={o.id}>
            <td>{dayMonth(Date.parse(o.at))}, {o.at.slice(11, 16)}</td>
            <td>{o.items.map((i, n) => <span key={n} className="chalk-item">{i.listing_id ? <Link href={`/admin/etsy/${i.listing_id}`}>{i.name}</Link> : i.name}{i.qty > 1 ? ` × ${i.qty}` : ''}</span>)}</td>
            {etsy && <td data-label="Desconto">{eur(o.discount)}</td>}
            <td data-label="Valor">{eur(o.revenue)}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  )
}

function Definition({ etsy }: { etsy: boolean }) {
  return (
    <p className="dim">
      {etsy
        ? 'Receita = preço dos artigos menos os descontos de cada encomenda, sem portes, impostos nem taxas do Etsy. Ficam de fora as canceladas, as reembolsadas por inteiro e as por pagar. Um reembolso parcial não é descontado.'
        : 'Receita = preço de tabela × quantidade da última cópia. Não tem descontos nem reembolsos.'}
    </p>
  )
}

function Product({ p, source, back }: { p: MotorProduct; source: string; back: () => void }) {
  return (
    <>
      <h3>{p.name}</h3>
      <div className="chalk-scroll"><table className="stack">
        <thead><tr><th>Métrica</th><th>Valor</th><th>Janela</th><th>Fonte e data</th></tr></thead>
        <tbody>
          <tr><td>Vendas (artigos)</td><td data-label="Valor">{p.sales}</td><td data-label="Janela">desde {dayMonth(Date.parse(p.published))}</td><td data-label="Fonte">{source.replace('Fonte: ', '')}</td></tr>
          <tr><td>Views</td><td data-label="Valor">{p.views ?? none}</td><td data-label="Janela">total desde a publicação</td><td data-label="Fonte">{p.statsAt ? `Etsy, lido ${at(p.statsAt)}` : 'ainda não lido do Etsy'}</td></tr>
          <tr><td>Favoritos</td><td data-label="Valor">{p.favorers ?? none}</td><td data-label="Janela">total atual</td><td data-label="Fonte">{p.statsAt ? `Etsy, lido ${at(p.statsAt)}` : 'ainda não lido do Etsy'}</td></tr>
        </tbody>
      </table></div>
      <p>
        <button type="button" onClick={back}>← Todos os produtos</button> · <Link href={`/admin/etsy/${p.listing_id}`}>Abrir a ficha com o histórico</Link>
      </p>
    </>
  )
}
