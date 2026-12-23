'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { ELEVATOR_RIDE_EVENT, requestElevatorRide, type FloorId } from './elevator-bus'
import './elevator.css'

export { requestElevatorRide, type FloorId }
type RideDirection = 'to-trading' | 'to-etsy'

/**
 * Transição entre pisos, disparada só pelo elevador desenhado dentro do 3D
 * (ao lado do escritório do Muse / do Maurício). Não há aba nem botão fora
 * da cena: clica-se no elevador, o site desvanece suavemente, a paleta
 * inverte (claro Etsy <-> dark trading) e as abas do outro piso aparecem.
 */
export function ElevatorTransitionHost() {
  const router = useRouter()
  const pathname = usePathname()
  const [ride, setRide] = useState<{ dir: RideDirection; phase: 'fading' | 'arriving' } | null>(null)
  const timers = useRef<number[]>([])
  const active = useRef<{ dest: string; pushed: boolean; arrived: boolean } | null>(null)

  const clearTimers = () => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
  }

  const arrive = () => {
    if (!active.current || active.current.arrived) return
    active.current.arrived = true
    setRide((cur) => (cur ? { ...cur, phase: 'arriving' } : null))
    timers.current.push(
      window.setTimeout(() => {
        setRide(null)
        active.current = null
      }, 650),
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
      active.current = { dest, pushed: false, arrived: false }
      setRide({ dir: up ? 'to-trading' : 'to-etsy', phase: 'fading' })
      router.prefetch(dest)
      // desvanece primeiro; a rota troca por baixo do véu, sem salto visual
      timers.current.push(
        window.setTimeout(() => {
          if (!active.current) return
          active.current.pushed = true
          router.push(dest)
        }, 420),
      )
      timers.current.push(window.setTimeout(() => arrive(), 2600))
    }
    window.addEventListener(ELEVATOR_RIDE_EVENT, onRide)
    return () => {
      window.removeEventListener(ELEVATOR_RIDE_EVENT, onRide)
      clearTimers()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router])

  useEffect(() => {
    const cur = active.current
    if (!cur || !cur.pushed || cur.arrived) return
    if (pathname.startsWith(cur.dest)) {
      timers.current.push(window.setTimeout(() => arrive(), 180))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  if (!ride) return null
  const up = ride.dir === 'to-trading'
  return (
    <div
      className={`floor-fade ${ride.dir} ${ride.phase}`}
      role="status"
      aria-live="polite"
      aria-label={up ? 'A subir para o piso Trading' : 'A descer para o piso Etsy'}
    >
      <span className="floor-fade-pill">{up ? '1 ▲ 2 · Trading' : '2 ▼ 1 · Etsy'}</span>
    </div>
  )
}
