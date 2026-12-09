import { LiveRefresh } from './live'
import Link from 'next/link'
import { etsyStatus, resolveTaxonomy } from '@/lib/etsy'
import { listListings, type ListingStatus } from '@/lib/listings'
import { sendAllReady } from './actions'
import { Flash, ListingRow } from './ui'
import { Submit } from './submit'

export const maxDuration = 300

export default async function Overview({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { ok, error } = await searchParams
  const [all, etsy] = await Promise.all([listListings(), etsyStatus()])
  const tax = etsy.connected ? await resolveTaxonomy().catch(() => null) : null
  const n = (s: ListingStatus) => all.filter((l) => l.status === s).length
  const ready = n('ready')

  const setup = [
    { done: etsy.configured, text: 'Chaves da app Etsy na Vercel (ETSY_API_KEY, ETSY_SHARED_SECRET)' },
    { done: etsy.connected, text: etsy.connected ? `Loja ligada${etsy.shop_name ? `: ${etsy.shop_name}` : ''}` : 'Ligar a loja Etsy' },
    { done: !!tax, text: tax ? `Categoria: ${tax.path}` : 'Categoria (escolhida automaticamente ao ligar a loja)' },
  ]
  const setupDone = setup.every((s) => s.done)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Visão geral</h1>
          <p>Piloto automático: tudo o que entra na fila vai sozinho para rascunho no Etsy (verifica a cada 10 min). Tu só publicas.</p>
        </div>
        <form action={sendAllReady}>
          <Submit className="btn primary" disabled={!ready || !setupDone} pending={`A enviar ${ready}… (~15 s cada)`}>
            Enviar já {ready || ''}
          </Submit>
        </form>
      </div>

      <Flash ok={ok} error={error} />
      <LiveRefresh active={all.some((l) => l.status === 'sending')} />

      <div className="kpis">
        <Link className="kpi" href="/admin/anuncios?estado=ready"><span>Na fila</span><b>{ready}</b><small>prontos a enviar</small></Link>
        <Link className="kpi" href="/admin/anuncios?estado=draft"><span>Rascunhos</span><b>{n('draft')}</b><small>à espera do teu clique</small></Link>
        <Link className="kpi" href="/admin/anuncios?estado=active"><span>Publicados</span><b>{n('active')}</b><small>ativos no Etsy</small></Link>
        <Link className="kpi" href="/admin/anuncios?estado=failed"><span>Com erro</span><b>{n('failed')}</b><small>precisam de atenção</small></Link>
      </div>

      <div className="grid-2">
        <section className="panel">
          <header>
            <h2>Últimos anúncios</h2>
            <Link href="/admin/anuncios" className="muted">Ver todos →</Link>
          </header>
          {all.length ? (
            <ul className="list">{all.slice(0, 8).map((l) => <ListingRow key={l.id} l={l} />)}</ul>
          ) : (
            <div className="empty-state">Ainda não há anúncios. A tarefa diária mete-os aqui às 8h40.</div>
          )}
        </section>

        <div>
          <section className="panel">
            <header><h2>Ligação ao Etsy</h2>{setupDone && <span className="badge active">Pronto</span>}</header>
            <div className="body">
              <ul className="steps">
                {setup.map((s, i) => (
                  <li key={i} className={s.done ? 'done' : 'todo'}><i>{s.done ? '✓' : i + 1}</i><span>{s.text}</span></li>
                ))}
              </ul>
              {!setupDone && <p style={{ marginTop: 14 }}><Link className="btn" href="/admin/definicoes">Abrir definições</Link></p>}
            </div>
          </section>

          <section className="panel">
            <header><h2>Como funciona</h2></header>
            <div className="body">
              <ul className="steps">
                <li className="done"><i>1</i><span>8h40 — pesquisa, produto, imagens e Drive. Entra na fila.</span></li>
                <li className="done"><i>2</i><span>Em até 10 min o motor cria o rascunho no Etsy: texto, tags, categoria, 5 imagens e PDF de entrega.</span></li>
                <li className="todo"><i>3</i><span>Tu revês no Etsy e carregas em <b>Publicar</b>.</span></li>
              </ul>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
