import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentAdmin } from '@/lib/session'
import { countByStatus } from '@/lib/listings'
import { signOut } from '../login/actions'
import { Nav } from './nav'
import './admin.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: { default: 'Alter Ego HQ', template: '%s · Alter Ego HQ' } }

/** Contador da fila: chega depois, sem atrasar o resto da página. */
async function ReadyBadge() {
  const n = await countByStatus('ready').catch(() => 0)
  return n > 0 ? <span className="count">{n}</span> : null
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentAdmin()
  if (!user) redirect('/login')

  return (
    <div className="app">
      <aside className="sidebar">
        <Link href="/admin" className="brand">
          <div className="brand-mark">AE</div>
          <div>
            <b>Alter Ego HQ</b>
            <small>Etsy · produtos digitais</small>
          </div>
        </Link>
        <Nav readyBadge={<Suspense fallback={null}><ReadyBadge /></Suspense>} />
        <div className="me">
          <span>{user.email}</span>
          <form action={signOut}><button>Terminar sessão</button></form>
        </div>
      </aside>
      <div className="content">{children}</div>
    </div>
  )
}
