import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentAdmin } from '@/lib/session'
import { db } from '@/lib/db'
import { signOut } from '../login/actions'
import { Nav } from './nav'
import './admin.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Painel' }

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentAdmin()
  if (!user) redirect('/login')

  const { count } = await db().from('listings').select('id', { count: 'exact', head: true }).eq('status', 'ready')

  return (
    <div className="app">
      <aside className="sidebar">
        <Link href="/admin" className="brand">
          <div className="brand-mark">MD</div>
          <div>
            <b>Motor Digital</b>
            <small>Etsy · produtos digitais</small>
          </div>
        </Link>
        <Nav readyCount={count ?? 0} />
        <div className="me">
          <span>{user.email}</span>
          <form action={signOut}><button>Terminar sessão</button></form>
        </div>
      </aside>
      <div className="content">{children}</div>
    </div>
  )
}
