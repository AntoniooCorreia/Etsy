'use client'

import { usePathname } from 'next/navigation'
import { useState } from 'react'

/**
 * Barra lateral do painel. No telemóvel (mobile.css) vira uma barra fixa no topo com o botão "Menu";
 * no computador o botão não aparece e a barra fica como sempre.
 */
export function Sidebar({ brand, children }: { brand: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname()
  // guarda a página onde se abriu: ao mudar de página o menu fecha sozinho
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === path
  return (
    <aside
      className={`sidebar ${open ? 'open' : ''} ${path.startsWith('/admin/trading') ? 'trading' : ''}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        setOpenAt(null)
        document.getElementById('menu-toggle')?.focus()
      }}
    >
      {brand}
      <button id="menu-toggle" type="button" className="menu-toggle" aria-expanded={open} aria-controls="menu" onClick={() => setOpenAt(open ? null : path)}>
        {open ? 'Fechar' : 'Menu'}
      </button>
      {/* tocar num link fecha logo, também quando é o da página onde já se está */}
      <div id="menu" className="menu" onClick={(e) => (e.target as HTMLElement).closest('a') && setOpenAt(null)}>
        {children}
      </div>
    </aside>
  )
}
