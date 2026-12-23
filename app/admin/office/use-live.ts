'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { POLL_MS, type Live, type LiveSame } from '@/lib/kpis-live-shared'

export type Link = 'ligado' | 'falha' | 'sem_sessao' | 'pausa'

/**
 * Pergunta ao nosso servidor de 30 em 30 s (proteção da quota Supabase), um pedido de cada vez. Pára com o separador escondido e recomeça logo
 * que volta. Se falhar, espera cada vez mais, até 5 min; se a sessão terminou, não insiste.
 */
export function useLive(initial: Live) {
  const [live, setLive] = useState(initial)
  const [link, setLink] = useState<Link>('ligado')
  // hora do servidor: os "há X s" não dependem do relógio do computador
  const [now, setNow] = useState(() => Date.parse(initial.now))
  const skew = useRef<number | null>(null)
  const cur = useRef(initial)
  const wake = useRef<(fresh?: boolean) => void>(() => {})

  const take = useCallback((next: Live) => {
    cur.current = next
    setLive(next)
  }, [])
  // a página também se atualiza sozinha: fica a mais recente
  useEffect(() => {
    if (Date.parse(initial.now) > Date.parse(cur.current.now)) take(initial)
  }, [initial, take])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: AbortController | null = null
    let failures = 0
    let stopped = false
    const plan = (ms: number) => { clearTimeout(timer); if (!stopped) timer = setTimeout(() => poll(), ms) }
    const poll = async (fresh = false) => {
      if (document.visibilityState !== 'visible') return setLink('pausa')
      request?.abort()
      const mine = (request = new AbortController())
      const limit = setTimeout(() => mine.abort(), 15_000)
      let wait = POLL_MS
      try {
        const res = await fetch(`/api/admin/kpis?v=${cur.current.v}${fresh ? '&fresco=1' : ''}`, { cache: 'no-store', signal: mine.signal })
        if (res.status === 401) { stopped = true; return setLink('sem_sessao') }
        if (!res.ok) {
          wait = Number(res.headers.get('retry-after') ?? 0) * 1000
          throw new Error(String(res.status))
        }
        const body = (await res.json()) as Live | LiveSame
        if (mine !== request) return
        failures = 0
        skew.current = Date.parse(body.now) - Date.now()
        setNow(Date.parse(body.now))
        setLink('ligado')
        const at = body.sources.find((s) => s.key === 'orders')?.readAt ?? null
        const base = 'same' in body ? { ...cur.current, now: body.now, sources: body.sources, quota: body.quota } : body
        take(base.board.source === 'etsy' && at ? { ...base, board: { ...base.board, readAt: at } } : base)
      } catch {
        if (mine !== request) return
        failures++
        setLink('falha')
        wait = Math.max(Number.isFinite(wait) ? wait : 0, Math.min(POLL_MS * 2 ** failures, 300_000))
      } finally {
        clearTimeout(limit)
      }
      plan(wait)
    }
    wake.current = (fresh) => { if (!stopped) { clearTimeout(timer); void poll(fresh) } }
    const visible = () => {
      if (stopped) return
      clearTimeout(timer)
      if (document.visibilityState === 'visible') void poll()
      else setLink('pausa')
    }
    document.addEventListener('visibilitychange', visible)
    const clock = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now() + (skew.current ?? 0)) }, 1000)
    void poll()
    return () => {
      stopped = true
      request?.abort()
      request = null
      clearTimeout(timer)
      clearInterval(clock)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [take])

  const refresh = useCallback(() => wake.current(true), [])
  return { live, link, now, refresh }
}
