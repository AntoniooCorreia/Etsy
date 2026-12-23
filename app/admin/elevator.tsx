'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { ELEVATOR_RIDE_EVENT, requestElevatorRide, type FloorId } from './elevator-bus'
import './elevator.css'

export { requestElevatorRide, type FloorId }
type RideDirection = 'to-trading' | 'to-etsy'

const RIDE_EVENT = ELEVATOR_RIDE_EVENT

/**
 * Host global da transição de elevador montado no AdminLayout.
 * Mantém as portas fechadas durante a troca de rota (/admin/office <-> /admin/trading)
 * e abre-as suavemente quando o novo piso (e a nova cor do site) já está montado.
 */
export function ElevatorTransitionHost() {
  const router = useRouter()
  const pathname = usePathname()
  const [ride, setRide] = useState<{ dir: RideDirection; phase: 'closing' | 'opening' } | null>(null)
  const timers = useRef<number[]>([])
  const active = useRef<{ dest: string; pushed: boolean; opened: boolean } | null>(null)

  const clearTimers = () => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
  }

  const openDoors = () => {
    if (!active.current || active.current.opened) return
    active.current.opened = true
    setRide((cur) => (cur ? { ...cur, phase: 'opening' } : null))
    timers.current.push(
      window.setTimeout(() => {
        setRide(null)
        active.current = null
      }, 620),
    )
  }

  useEffect(() => {
    const onRide = (ev: Event) => {
      const from = (ev as CustomEvent<{ from: FloorId }>).detail?.from
      if (!from || active.current) return
      const up = from === 'etsy'
      const dest = up ? '/admin/trading' : '/admin/office'
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        router.push(dest)
        return
      }
      clearTimers()
      active.current = { dest, pushed: false, opened: false }
      setRide({ dir: up ? 'to-trading' : 'to-etsy', phase: 'closing' })
      router.prefetch(dest)
      // fecha as portas e navega atrás delas
      timers.current.push(
        window.setTimeout(() => {
          if (!active.current) return
          active.current.pushed = true
          router.push(dest)
        }, 560),
      )
      // segurança: se a navegação demorar ou for para a mesma rota, abre as portas na mesma
      timers.current.push(window.setTimeout(() => openDoors(), 2400))
    }
    window.addEventListener(RIDE_EVENT, onRide)
    return () => {
      window.removeEventListener(RIDE_EVENT, onRide)
      clearTimers()
    }
  }, [router])

  // assim que a nova rota chega (com as portas já fechadas), segura brevemente e abre-as suavemente
  useEffect(() => {
    const cur = active.current
    if (!cur || !cur.pushed || cur.opened) return
    if (pathname.startsWith(cur.dest)) {
      timers.current.push(window.setTimeout(() => openDoors(), 240))
    }
  }, [pathname])

  if (!ride) return null
  const up = ride.dir === 'to-trading'
  return (
    <div
      className={`el-ride ${ride.dir} ${ride.phase}`}
      role="status"
      aria-live="polite"
      aria-label={up ? 'A subir para o piso Trading' : 'A descer para o piso Etsy'}
    >
      <div className="el-ride-door left" />
      <div className="el-ride-door right" />
      <div className="el-ride-core">
        <span className="el-ride-floor">{up ? '1 → 2' : '2 → 1'}</span>
        <b>{up ? '▲ Trading Floor' : '▼ Piso Etsy'}</b>
        <small>{up ? 'Bottrading · Maurício e os traders à espera' : 'AntonioLabHQ · loja e Office'}</small>
      </div>
    </div>
  )
}

/** Elevador AntonioLabHQ (fallback acessível ao lado dos KPIs / cabeçalho). */
export function Elevator({ current }: { current: FloorId }) {
  const up = current === 'etsy'
  const dest = up ? '/admin/trading' : '/admin/office'

  function handleClick(e: React.MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    requestElevatorRide(current)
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
      <a className="el-btn" href={dest} onClick={handleClick} aria-label={up ? 'Subir ao piso Trading' : 'Descer ao piso Etsy'}>
        <b aria-hidden>{up ? '▲' : '▼'}</b>
        {up ? 'Subir ao Trading' : 'Descer ao Etsy'}
      </a>
      <div className="el-floors" aria-hidden>
        <span className={up ? '' : 'on'}>2 · Trading</span>
        <span className={up ? 'on' : ''}>1 · Etsy</span>
      </div>
    </aside>
  )
}
