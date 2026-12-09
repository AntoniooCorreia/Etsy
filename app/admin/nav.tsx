'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  { href: '/admin', label: 'Visão geral', exact: true },
  { href: '/admin/anuncios', label: 'Anúncios' },
  { href: '/admin/limpeza', label: 'Limpeza da loja' },
  { href: '/admin/definicoes', label: 'Definições' },
]

export function Nav({ readyCount }: { readyCount: number }) {
  const path = usePathname()
  const on = (href: string, exact?: boolean) => (exact ? path === href : path.startsWith(href))
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={on(l.href, l.exact) ? 'on' : ''}>
          {l.label}
          {l.href === '/admin/anuncios' && readyCount > 0 && <span className="count">{readyCount}</span>}
        </Link>
      ))}
      <div className="nav-label">Plano B</div>
      <Link href="/admin/motor" className={on('/admin/motor') ? 'on' : ''}>Motor (loja própria)</Link>
    </nav>
  )
}
