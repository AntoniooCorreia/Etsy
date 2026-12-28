import { LiveRefresh } from '../live'
import Link from 'next/link'
import { categoryChecks, listListingSummaries, publishedDates, STATUS_LABEL, type ListingStatus } from '@/lib/listings'
import { sendAllReady, syncAll } from '../actions'
import { Flash, ListingRow } from '../ui'
import { Submit } from '../submit'

export const maxDuration = 300

const FILTERS: (ListingStatus | 'todos')[] = ['todos', 'ready', 'draft', 'publish', 'active', 'failed', 'archived']

export default async function Listings({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; ok?: string; error?: string }>
}) {
  const { estado, ok, error } = await searchParams
  const current = (FILTERS as string[]).includes(estado ?? '') ? (estado as ListingStatus | 'todos') : 'todos'
  const [all, checks, dates] = await Promise.all([listListingSummaries(), categoryChecks(), publishedDates()])
  const rows = current === 'todos' ? all.filter((l) => l.status !== 'archived') : all.filter((l) => l.status === current)
  const count = (s: ListingStatus) => all.filter((l) => l.status === s).length

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Anúncios</h1>
          <p>Tudo o que entrou na fila e o estado de cada um no Etsy.</p>
        </div>
        <div className="actions">
          <form action={syncAll}><Submit pending="A atualizar…">Atualizar estados</Submit></form>
          <form action={sendAllReady}><Submit className="btn primary" disabled={!count('ready')} pending={`A enviar… (~15 s cada)`}>Enviar prontos ({count('ready')})</Submit></form>
        </div>
      </div>

      <Flash ok={ok} error={error} />
      <LiveRefresh active={all.some((l) => l.status === 'sending')} />

      <div className="tabs">
        {FILTERS.map((f) => (
          <Link key={f} href={f === 'todos' ? '/admin/anuncios' : `/admin/anuncios?estado=${f}`} className={current === f ? 'on' : ''}>
            {f === 'todos' ? 'Todos' : STATUS_LABEL[f]} {f !== 'todos' && `(${count(f)})`}
          </Link>
        ))}
      </div>

      <section className="panel">
        {rows.length ? (
          <ul className="list">{rows.map((l) => <ListingRow key={l.id} l={l} checked={checks.get(l.id)} publishedOn={dates.get(l.id)} />)}</ul>
        ) : (
          <div className="empty-state">Nada aqui.</div>
        )}
      </section>
    </>
  )
}
