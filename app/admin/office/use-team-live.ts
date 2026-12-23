'use client'

import { useEffect, useState } from 'react'
import type { OfficeData, TeamLive } from './types'

export type TeamLink = 'a_ligar' | 'ao_vivo' | 'falha' | 'espera'

/** Sem rato, teclado ou toque durante este tempo, a ligação fecha: um separador esquecido não gasta o servidor o dia todo. */
export const IDLE_MS = 5 * 60_000
const RETRY_MS = [15_000, 30_000, 60_000, 120_000]
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/**
 * Estados da equipa de 15 em 15 s (proteção da quota Supabase). Junta-os aos dados da página, que continua a atualizar-se sozinha de 2 em 2 min:
 * ganha sempre a leitura mais recente, por isso, sem ligação, o Office fica como era.
 */
export function useTeamLive(data: OfficeData): { data: OfficeData; link: TeamLink; at: string | null } {
  const [team, setTeam] = useState<TeamLive | null>(null)
  const [link, setLink] = useState<TeamLink>('a_ligar')
  const [at, setAt] = useState<string | null>(null)

  useEffect(() => {
    let source: EventSource | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let idle: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let lastActive = Date.now()

    const close = () => { clearTimeout(retry); source?.close(); source = null }
    const rest = () => { close(); clearTimeout(idle); idle = undefined; setLink('espera') }
    const checkIdle = () => {
      const left = lastActive + IDLE_MS - Date.now()
      if (left <= 0) rest()
      else idle = setTimeout(checkIdle, left)
    }
    const open = () => {
      close()
      setLink('a_ligar')
      const mine = (source = new EventSource('/api/admin/office/estados'))
      const on = <T,>(name: string, take: (body: T) => void) => mine.addEventListener(name, (e) => take(JSON.parse((e as MessageEvent<string>).data) as T))
      const good = (now: string) => { failures = 0; setLink('ao_vivo'); setAt(now) }
      on<TeamLive>('estado', (t) => { setTeam(t); good(t.now) })
      on<{ now: string }>('hora', (t) => good(t.now))
      on('falha', () => setLink('falha'))
      mine.onerror = () => {
        if (mine !== source) return
        // fim normal de uma ligação: o browser volta a ligar sozinho
        if (mine.readyState !== EventSource.CLOSED) return setLink((l) => (l === 'falha' ? l : 'a_ligar'))
        setLink('falha')
        retry = setTimeout(open, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
      }
    }
    const start = () => { lastActive = Date.now(); open(); clearTimeout(idle); checkIdle() }
    const active = () => {
      lastActive = Date.now()
      if (!idle && document.visibilityState === 'visible') start()
    }
    const visible = () => (document.visibilityState === 'visible' ? start() : rest())

    if (typeof EventSource === 'undefined') return setLink('falha')
    if (document.visibilityState === 'visible') start()
    else setLink('espera')
    document.addEventListener('visibilitychange', visible)
    for (const e of ACTIVITY) window.addEventListener(e, active, { passive: true })
    return () => {
      close()
      clearTimeout(idle)
      document.removeEventListener('visibilitychange', visible)
      for (const e of ACTIVITY) window.removeEventListener(e, active)
    }
  }, [])

  return { data: team && Date.parse(team.now) > Date.parse(data.now) ? { ...data, ...team } : data, link, at }
}
