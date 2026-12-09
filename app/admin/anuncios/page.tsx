import Link from 'next/link'
import { listListings, STATUS_LABEL, type ListingStatus } from '@/lib/listings'
import { sendAllReady, syncAll } from '../actions'
import { Flash, ListingRow } from '../ui'

export const maxDuration = 300

const FILTERS: (ListingStatus | 'todos')[] = ['todos', 'ready', 'draft', 'active', 'failed', 'archived']

export default async function Listings({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; ok?: string; error?: string }>
}) {
  const { estado, ok, error } = await searchParams
  const current = (FILTERS as string[]).includes(estado ?? '') ? (estado as ListingStatus | 'todos') : 'todos'
  const all = await listListings()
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
          <form action={syncAll}><button className="btn">Atualizar estados</button></form>
          <form action={sendAllReady}><button className="btn primary" disabled={!count('ready')}>Enviar prontos ({count('ready')})</button></form>
        </div>
      </div>

      <Flash ok={ok} error={error} />

      <div className="tabs">
        {FILTERS.map((f) => (
          <Link key={f} href={f === 'todos' ? '/admin/anuncios' : `/admin/anuncios?estado=${f}`} className={current === f ? 'on' : ''}>
            {f === 'todos' ? 'Todos' : STATUS_LABEL[f]} {f !== 'todos' && `(${count(f)})`}
          </Link>
        ))}
      </div>

      <section className="panel">
        {rows.length ? (
          <ul className="list">{rows.map((l) => <ListingRow key={l.id} l={l} />)}</ul>
        ) : (
          <div className="empty-state">Nada aqui.</div>
        )}
      </section>
    </>
  )
}
