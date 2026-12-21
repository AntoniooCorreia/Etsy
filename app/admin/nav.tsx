'use client'

import Link, { useLinkStatus } from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  { href: '/admin', label: 'Visão geral', exact: true },
  { href: '/admin/office', label: 'Office' },
  { href: '/admin/programacao', label: 'Programação' },
  { href: '/admin/anuncios', label: 'Anúncios' },
  { href: '/admin/registo', label: 'Registo' },
  { href: '/admin/custos', label: 'Custos' },
  { href: '/admin/limpeza', label: 'Limpeza da loja' },
  { href: '/admin/definicoes', label: 'Definições' },
]

/** Mostra um pequeno indicador no link clicado enquanto a página abre. */
function Pending() {
  const { pending } = useLinkStatus()
  return pending ? <span className="spinner" aria-hidden /> : null
}

export function Nav({ readyBadge }: { readyBadge?: React.ReactNode }) {
  const path = usePathname()
  const on = (href: string, exact?: boolean) => (exact ? path === href : path.startsWith(href))
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={on(l.href, l.exact) ? 'on' : ''}>
          {l.label}
          <Pending />
          {l.href === '/admin/anuncios' && readyBadge}
        </Link>
      ))}
      <div className="nav-label">Plano B</div>
      <Link href="/admin/motor" className={on('/admin/motor') ? 'on' : ''}>Motor (loja própria)<Pending /></Link>
    </nav>
  )
}
