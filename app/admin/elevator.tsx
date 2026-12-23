'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import './elevator.css'

/** Elevador AntonioLabHQ: clicar fecha as portas, o site muda de cor e chega ao outro piso. */
export function Elevator({ current }: { current: 'etsy' | 'trading' }) {
  const router = useRouter()
  const [riding, setRiding] = useState(false)
  const up = current === 'etsy'
  const dest = up ? '/admin/trading' : '/admin/office'

  function ride(e: React.MouseEvent) {
    e.preventDefault()
    if (riding) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) { router.push(dest); return }
    setRiding(true)
    router.prefetch(dest)
    window.setTimeout(() => router.push(dest), 850)
    window.setTimeout(() => setRiding(false), 1600)
  }

  return (
    <aside className={`elevator ${current}`} aria-label="Elevador entre pisos">
      <div className="el-sign">ELEVADOR</div>
      <div className="el-display" aria-hidden>
        <span className={up ? '' : 'on'}>2</span>
        <i>{up ? '▲' : '▼'}</i>
        <span className={up ? 'on' : ''}>1</span>
      </div>
      <div className="el-doors" aria-hidden><span /><span /></div>
      <p className="el-here">{up ? 'Estás no piso 1 · Etsy' : 'Estás no piso 2 · Trading'}</p>
      <a className="el-btn" href={dest} onClick={ride} aria-label={up ? 'Subir ao piso Trading' : 'Descer ao piso Etsy'}>
        <b aria-hidden>{up ? '▲' : '▼'}</b>
        {up ? 'Subir ao Trading' : 'Descer ao Etsy'}
      </a>
      <div className="el-floors" aria-hidden>
        <span className={up ? '' : 'on'}>2 · Trading</span>
        <span className={up ? 'on' : ''}>1 · Etsy</span>
      </div>
      {riding && (
        <div className={`el-ride ${up ? 'to-trading' : 'to-etsy'}`} role="status" aria-label={up ? 'A subir para o piso Trading' : 'A descer para o piso Etsy'}>
          <div className="el-ride-door left" /><div className="el-ride-door right" />
          <div className="el-ride-core">
            <span className="el-ride-floor">{up ? '1 → 2' : '2 → 1'}</span>
            <b>{up ? '▲ Trading Floor' : '▼ Piso Etsy'}</b>
            <small>{up ? 'Bottrading · Maurício e os traders à espera' : 'AntonioLabHQ · loja e Office'}</small>
          </div>
        </div>
      )}
    </aside>
  )
}
