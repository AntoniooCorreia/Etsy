import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentAdmin } from '@/lib/session'
import { countByStatus } from '@/lib/listings'
import { signOut } from '../login/actions'
import { Nav } from './nav'
import { Sidebar } from './sidebar'
import { ElevatorTransitionHost } from './elevator'
import './admin.css'
import './mobile.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: { default: 'AntonioLabHQ', template: '%s · AntonioLabHQ' } }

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
      <Sidebar
        brand={
          <Link href="/admin" className="brand">
            <div className="brand-mark">AL</div>
            <div>
              <b>AntonioLabHQ</b>
              <small>Etsy · produtos digitais</small>
            </div>
          </Link>
        }
      >
        <Nav readyBadge={<Suspense fallback={null}><ReadyBadge /></Suspense>} />
        <div className="me">
          <span>{user.email}</span>
          <form action={signOut}><button>Terminar sessão</button></form>
        </div>
      </Sidebar>
      <div className="content">{children}</div>
      <ElevatorTransitionHost />
    </div>
  )
}
