'use client'

import Link from 'next/link'
import { useActionState, useEffect } from 'react'
import { SOURCES, ago, freshness, type Live, type SourceKey, type SourceStatus, type Winner } from '@/lib/kpis-live-shared'
import { dayMonth } from '@/lib/kpis'
import { Submit } from '../submit'
import { KpiBoard } from './kpi-board'
import { useLive, type Link as Conn } from './use-live'
import { changeWinner, type WinnerForm } from './winners-action'

const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`
const money = (cents: number, currency: string) => { const n = `${cents < 0 ? '−' : ''}${(Math.abs(cents) / 100).toFixed(2).replace('.', ',')}`; return `${n} ${currency === 'EUR' ? '€' : currency}` }
const moment = (iso: string) => new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })
const int = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
const signed = (n: number) => `${n < 0 ? '−' : '+'}${int(Math.abs(n))}`
const day = (iso: string) => dayMonth(Date.parse(iso))
const none = <em className="chalk-none">indisponível</em>
const every = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`)

/** Quadro de KPIs ligado ao servidor: os números mudam sozinhos, sem recarregar a página. */
export function KpiLive({ initial, fontClass }: { initial: Live; fontClass?: string }) {
  const { live, link, now, refresh } = useLive(initial)
  const src = (k: SourceKey) => live.sources.find((s) => s.key === k)!
  return (
    <KpiBoard board={live.board} fontClass={fontClass} head={<Status live={live} link={link} now={now} />}>
      <Tiles live={live} src={src} now={now} />
      <Bank live={live} src={src('ledger')} orders={src('orders')} now={now} />
      <Winners live={live} src={src('tracked')} now={now} refresh={refresh} />
    </KpiBoard>
  )
}

const LINK: Record<Exclude<Conn, 'ligado'>, string> = {
  falha: 'Sem ligação ao painel. Os números podem estar desatualizados; volto a tentar sozinho.',
  sem_sessao: 'A sessão terminou. Os números pararam: entra outra vez para continuarem.',
  pausa: 'Em pausa enquanto o separador está escondido.',
}

function Status({ live, link, now }: { live: Live; link: Conn; now: number }) {
  const ok = link === 'ligado'
  return (
    <details className="live-status">
      <summary>
        <i className={`live-dot ${ok ? 'on' : link === 'pausa' ? '' : 'bad'}`} aria-hidden />
        <span>{ok ? `Atualizado ${ago(live.now, now)}` : `${LINK[link]} Última resposta ${ago(live.now, now)}.`}</span>
        <u>Fontes e frequência</u>
      </summary>
      <p>O quadro pergunta ao painel de 30 em 30 segundos. O painel lê o Etsy ao ritmo abaixo, uma só vez para todos os que estiverem a ver, e só quando alguém está a ver. Não usa IA.</p>
      <table className="stack">
        <thead><tr><th>Fonte (API do Etsy)</th><th>Lê o Etsy</th><th>Última leitura</th><th>Estado</th></tr></thead>
        <tbody>
          {live.sources.map((s) => (
            <tr key={s.key}>
              <td>{SOURCES[s.key].label}<small>{SOURCES[s.key].what}</small></td>
              <td data-label="Lê o Etsy">a cada {every(s.every)}</td>
              <td data-label="Última leitura">{ago(s.readAt, now)}</td>
              <td data-label="Estado"><Fresh s={s} now={now} long /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {live.quota && <p className="dim">Pedidos que o Etsy ainda aceita nas próximas 24 h: {int(live.quota.remaining)} de {int(live.quota.limit)}. Abaixo de metade, as leituras abrandam sozinhas.</p>}
    </details>
  )
}

function Fresh({ s, now, long = false }: { s: SourceStatus; now: number; long?: boolean }) {
  const f = freshness(s, now)
  if (f === 'fresco') return long ? <>em dia</> : <>lido {ago(s.readAt, now)}</>
  const wait = Math.ceil((Date.parse(s.nextAt) - now) / 1000)
  if (f === 'erro') return <span className="live-bad">erro: {s.error}. {s.readAt ? `Valor de ${ago(s.readAt, now)}. ` : ''}Nova tentativa {wait > 0 ? `daqui a ${wait < 90 ? `${wait} s` : `${Math.ceil(wait / 60)} min`}` : 'agora'}</span>
  if (f === 'sem_leitura') return <span className="live-bad">à espera da primeira leitura</span>
  return <span className="live-bad">desatualizado: lido {ago(s.readAt, now)}</span>
}

function Tiles({ live, src, now }: { live: Live; src: (k: SourceKey) => SourceStatus; now: number }) {
  const { today, shop, traffic } = live
  const since = traffic?.week ? `desde o registo de ${day(traffic.week.since)}` : 'sem registo de há 7 dias para comparar'
  return (
    <section aria-label="Números ao vivo">
      <h3>Agora</h3>
      <div className="live-tiles">
        <Tile title="Encomendas hoje" value={today && int(today.orders)} foot={<Fresh s={src('orders')} now={now} />}>
          {today ? `${eur(today.revenue)} de receita. Dia em UTC, como no Etsy` : 'só com as encomendas do Etsy'}
        </Tile>
        <Tile title="Views dos anúncios" value={traffic && int(traffic.views)} foot={<Fresh s={src('listings')} now={now} />}>
          {traffic && <>{traffic.week && <strong>{signed(traffic.week.views)} </strong>}{since}. O Etsy conta-as uma vez por dia</>}
        </Tile>
        <Tile title="Favoritos dos anúncios" value={traffic && int(traffic.favorers)} foot={<Fresh s={src('listings')} now={now} />}>
          {traffic && <>{traffic.week && <strong>{signed(traffic.week.favorers)} </strong>}{since}</>}
        </Tile>
        <Tile title="Favoritos da loja" value={shop && int(shop.favorers)} foot={<Fresh s={src('shop')} now={now} />}>
          {shop && `${int(shop.sold)} vendas desde sempre, ${int(shop.active)} anúncios ativos`}
        </Tile>
        <Tile title="Visitas" value={null}>A API do Etsy não dá as visitas. Só se veem no Shop Manager</Tile>
        <Tile title="Conversão" value={null}>Precisa das visitas, que a API do Etsy não dá</Tile>
      </div>
      {traffic && <p className="dim">Views e favoritos: soma dos {int(traffic.active)} anúncios ativos, desde que cada um existe.</p>}
    </section>
  )
}

/** O que há no Etsy Payments. Só mostra o que a API dá: nada aqui inicia ou altera transferências. */
function Bank({ live, src, orders, now }: { live: Live; src: SourceStatus; orders: SourceStatus; now: number }) {
  const b = live.balance
  const missing = <>Fonte: nenhuma. A API v3 do Etsy não tem este campo</>
  return (
    <section aria-label="Dinheiro para transferir para o banco" className="live-bank">
      <h3>Para transferir para o banco</h3>
      <div className="live-tiles">
        <div className="chalk-card live-tile bank-total">
          <span className="chalk-title">Saldo total no Etsy Payments</span>
          <b className={b ? 'chalk-big' : 'live-none'}>{b ? money(b.cents, b.currency) : none}</b>
          <span className="chalk-line">
            {b ? <>Derivado: é o saldo que o Etsy regista no último movimento, de {moment(b.entryAt)}. {b.cents < 0 ? 'Negativo: deves este valor ao Etsy' : 'Pode incluir dinheiro ainda retido, por isso não é o valor disponível'}</> : 'ainda sem leitura do livro de movimentos'}
          </span>
          <Account live={live} ledger={src} orders={orders} now={now} />
        </div>
        <Tile title="Disponível para transferir" value={null} foot={missing}>A API só dá o saldo total, sem separar o que já podes transferir. Vê-se no Shop Manager, como «Current»</Tile>
        <Tile title="Pendente, ainda não disponível" value={null} foot={missing}>A API não diz quanto do total ainda está retido. Vê-se no Shop Manager, como «Pending»</Tile>
        <Tile title="Próxima transferência" value={null} foot={missing}>A API não dá o montante nem a data prevista</Tile>
      </div>
    </section>
  )
}

/** A conta a giz: abertura + créditos − débitos = saldo, e onde está a diferença entre a receita e o saldo. */
function Account({ live, ledger, orders, now }: { live: Live; ledger: SourceStatus; orders: SourceStatus; now: number }) {
  const r = live.reconciliation
  const cur = live.balance?.currency ?? 'EUR'
  const plain = (c: number) => money(c, cur)
  const plus = (c: number) => `${c > 0 ? '+' : ''}${plain(c)}`
  const stale = [ledger, orders].some((s) => freshness(s, now) !== 'fresco')
  const good = (s: SourceStatus) => (s.readAt ? moment(s.readAt) : 'nunca')
  const source = (
    <span className="chalk-foot">
      <span>Fonte: API do Etsy — ledger-entries e receipts</span>
      {r && ledger.readAt && <span>Período: {day(r.from)} a {day(ledger.readAt)} de {r.from.slice(0, 4)}, dias em UTC. {int(r.moves)} movimentos e {int(r.orders)} encomendas</span>}
      <span>Última atualização boa: livro {good(ledger)}; encomendas {good(orders)}</span>
      <span>Livro: <Fresh s={ledger} now={now} /> · Encomendas: <Fresh s={orders} now={now} /></span>
    </span>
  )
  if (!r) return <><p className={live.reconciliationError ? 'live-bad' : 'dim'}>{live.reconciliationError ? `Contas indisponíveis: ${live.reconciliationError}` : 'As contas da receita ao saldo aparecem depois da próxima leitura do livro e das encomendas.'}</p>{source}</>
  return (
    <div className="chalk-account">
      {stale && <p className="chalk-warn live-bad">Contas com dados antigos: livro de {good(ledger)}, encomendas de {good(orders)}. O motivo está em baixo.</p>}
      <div className="chalk-sums">
        <table>
          <caption>Da receita ao saldo</caption>
          <tbody>
            <tr><th scope="row">Saldo de abertura<small>{r.openedAt ? `depois do movimento de ${moment(r.openedAt)}` : 'antes do primeiro movimento'}</small></th><td>{plain(r.opening)}</td></tr>
            {r.lines.map((l) => <tr key={l.key}><th scope="row">{l.label}{l.note && <small>{l.note}</small>}</th><td>{plus(l.cents)}</td></tr>)}
            <tr className="total"><th scope="row">Saldo final</th><td>{plain(r.closing)}</td></tr>
          </tbody>
        </table>
        <table>
          <caption>Onde está a diferença</caption>
          <tbody>
            <tr><th scope="row">Receita menos saldo final<small>{plain(r.revenue)} − {r.closing < 0 ? `(${plain(r.closing)})` : plain(r.closing)}</small></th><td>{plain(r.gap)}</td></tr>
            {r.parts.map((l) => <tr key={l.key}><th scope="row">{l.label}{l.note && <small>{l.note}</small>}</th><td>{plain(l.cents)}</td></tr>)}
            <tr className="total"><th scope="row">Total explicado</th><td>{plain(r.parts.reduce((s, l) => s + l.cents, 0))}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="chalk-proof">Abertura + créditos − débitos: {plain(r.opening)} + {plain(r.credits)} − {plain(r.debits)} = <strong>{plain(r.closing)}</strong></p>
      {source}
    </div>
  )
}

function Tile({ title, value, foot, children }: { title: string; value: string | null; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="chalk-card live-tile">
      <span className="chalk-title">{title}</span>
      <b className={value === null ? 'live-none' : 'chalk-big'}>{value ?? none}</b>
      <span className="chalk-line">{children}</span>
      {foot && <span className="chalk-foot"><span>{foot}</span></span>}
    </div>
  )
}

const BY = { muse: 'Muse', antonio: 'António' } as const

function Winners({ live, src, now, refresh }: { live: Live; src: SourceStatus; now: number; refresh: () => void }) {
  const [state, action] = useActionState<WinnerForm, FormData>(changeWinner, {})
  useEffect(() => { if (state.ok) refresh() }, [state, refresh])
  const b = live.board
  // sugestões para escrever menos: anúncios com vendas nos últimos 30 dias (é só uma lista, ninguém fica apontado)
  const inWindow = [...b.ordersThisMonth, ...b.only30].filter((o) => o.at >= b.last30.window.from)
  const sold = new Map<number, { name: string; n: number }>()
  for (const i of inWindow.flatMap((o) => o.items)) if (i.listing_id) sold.set(i.listing_id, { name: i.name, n: (sold.get(i.listing_id)?.n ?? 0) + i.qty })
  const options = [...sold].filter(([id]) => !live.winners.some((w) => w.listing_id === id)).sort((x, y) => y[1].n - x[1].n)
  return (
    <section aria-label="Produtos vencedores" className="live-winners">
      <h3>Produtos vencedores apontados pela equipa</h3>
      {live.winners.length === 0 ? <p>Ainda ninguém apontou vencedores. O António aponta aqui em baixo; o Muse aponta pela Sala.</p> : (
        <>
          <p className="dim">Ordem: vendas em 30 dias, depois vendas desde sempre, views e favoritos.</p>
          <table className="stack winners">
            <thead><tr><th>Produto</th><th>Vendas 30 dias</th><th>Vendas sempre</th><th>Views</th><th>Views 7 dias</th><th>Favoritos</th><th><span className="sr">Retirar</span></th></tr></thead>
            <tbody>{live.winners.map((w) => <WinnerRow key={w.listing_id} w={w} now={now} action={action} />)}</tbody>
          </table>
          <p className="dim">
            Vendas em 30 dias: artigos nas encomendas do Etsy, {b.last30.window.label}. Vendas desde sempre: cópia diária{live.salesCopyAt ? ` de ${day(live.salesCopyAt)}` : ''} mais as encomendas que entraram depois.
            Views e favoritos: total desde que o anúncio existe (<Fresh s={src} now={now} />). O Etsy conta as views uma vez por dia e mostra 0 a um anúncio que ainda não contou. Views em 7 dias: {live.traffic?.week ? `diferença para o registo diário de ${day(live.traffic.week.since)}` : 'sem registo para comparar'}. Visitas por anúncio: a API do Etsy não as dá.
          </p>
        </>
      )}
      <form action={action} className="winner-form">
        <label>Anúncio<input name="anuncio" list="winner-options" required maxLength={500} autoComplete="off" placeholder="link do Etsy ou número" /></label>
        <datalist id="winner-options">{options.map(([id, o]) => <option key={id} value={id}>{`${o.name.slice(0, 70)} (${o.n} em 30 dias)`}</option>)}</datalist>
        <label>Porquê (opcional)<input name="nota" maxLength={200} autoComplete="off" /></label>
        <Submit className="chalk-btn" pending="A gravar…">Apontar vencedor</Submit>
      </form>
      <p role="status" className={state.error ? 'live-bad' : ''}>{state.error ?? state.ok}</p>
    </section>
  )
}

function WinnerRow({ w, now, action }: { w: Winner; now: number; action: (f: FormData) => void }) {
  return (
    <tr>
      <td>
        <Link href={`/admin/etsy/${w.listing_id}`}>{w.name}</Link>
        <small>Apontado por {BY[w.by]} a {day(w.markedAt)}{w.note ? `: ${w.note}` : ''}{w.active ? '' : '. Já não está ativo'}</small>
      </td>
      <td data-label="Vendas 30 dias">{w.sales30 ?? none}{w.orders30 !== null && w.orders30 !== w.sales30 ? ` (${w.orders30} enc.)` : ''}</td>
      <td data-label="Vendas sempre">{w.salesAll ?? none}</td>
      <td data-label="Views">{w.views === null ? none : int(w.views)}</td>
      <td data-label="Views 7 dias">{w.views7 === null ? none : signed(w.views7)}</td>
      <td data-label="Favoritos">{w.favorers === null ? none : int(w.favorers)}{w.statsAt && now - Date.parse(w.statsAt) > 3 * 3600_000 ? <small>lido {ago(w.statsAt, now)}</small> : null}</td>
      <td>
        <form action={action}>
          <input type="hidden" name="anuncio" value={w.listing_id} />
          <input type="hidden" name="vencedor" value="0" />
          <Submit className="winner-off" pending="…"><span aria-hidden>Retirar</span><span className="sr">Retirar {w.name} dos vencedores</span></Submit>
        </form>
      </td>
    </tr>
  )
}
