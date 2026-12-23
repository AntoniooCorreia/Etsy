'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  USAGE_POLL_MAX_BACKOFF_MS,
  USAGE_POLL_MS,
  USAGE_POLL_TIMEOUT_MS,
  type UsageLiveResponse,
  type UsageLiveSnapshot,
} from '@/lib/usage-shared'

export type UsageLink = 'ligado' | 'falha' | 'sem_sessao' | 'pausa'

/**
 * Polling leve ao nosso servidor (/api/admin/office/usage) + relógio local de 1 em 1 s.
 * - Zero pedidos a modelos de IA: lê apenas a nossa BD.
 * - Um pedido de cada vez, só com separador visível.
 * - Backoff exponencial em falha (até 5 min); pára de imediato se a sessão expirar (401).
 * - Sem router.refresh() da página inteira.
 */
export function useUsageLive(initial: UsageLiveSnapshot, options: { includeHistory?: boolean; endpoint?: string } = {}) {
  const includeHistory = !!options.includeHistory
  const endpoint = options.endpoint ?? '/api/admin/office/usage'

  const [snapshot, setSnapshot] = useState<UsageLiveSnapshot>(initial)
  const [link, setLink] = useState<UsageLink>('ligado')
  // arranca na hora do servidor (igual no SSR e no cliente) e depois mexe de 1 em 1 s localmente
  const [nowMs, setNowMs] = useState<number>(() => Date.parse(initial.serverNow))
  const skew = useRef<number | null>(null)
  const cur = useRef<UsageLiveSnapshot>(initial)

  const take = useCallback((next: UsageLiveSnapshot) => {
    cur.current = next
    setSnapshot(next)
  }, [])

  // se a página voltar a renderizar no servidor com um registo mais recente, adota-o
  useEffect(() => {
    if (Date.parse(initial.serverNow) > Date.parse(cur.current.serverNow)) {
      take(initial)
      const serverTs = Date.parse(initial.serverNow)
      if (!Number.isNaN(serverTs)) setNowMs(serverTs)
    }
  }, [initial, take])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: AbortController | null = null
    let failures = 0
    let stopped = false

    const plan = (ms: number) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void poll(), ms)
    }

    const poll = async () => {
      if (stopped) return
      if (document.visibilityState !== 'visible') {
        setLink('pausa')
        return
      }
      request?.abort()
      const mine = (request = new AbortController())
      const limit = setTimeout(() => mine.abort(), USAGE_POLL_TIMEOUT_MS)
      let wait = USAGE_POLL_MS
      try {
        const qs = new URLSearchParams({ v: cur.current.v })
        if (includeHistory) qs.set('historico', '1')
        const res = await fetch(`${endpoint}?${qs.toString()}`, { cache: 'no-store', signal: mine.signal })
        if (mine !== request) return
        if (res.status === 401) {
          stopped = true
          setLink('sem_sessao')
          return
        }
        if (!res.ok) {
          const retry = Number(res.headers.get('retry-after') ?? 0) * 1000
          wait = Number.isFinite(retry) ? retry : 0
          throw new Error(String(res.status))
        }
        const body = (await res.json()) as UsageLiveResponse
        if (mine !== request) return
        failures = 0
        const serverTs = Date.parse(body.serverNow)
        if (!Number.isNaN(serverTs)) {
          skew.current = serverTs - Date.now()
          setNowMs(serverTs)
        }
        setLink('ligado')
        if ('same' in body && body.same) {
          const prev = cur.current
          take({
            ...prev,
            v: body.v,
            serverNow: body.serverNow,
            api: prev.api && body.apiReadAt ? { ...prev.api, readAt: body.apiReadAt } : prev.api,
          })
        } else {
          take(body as UsageLiveSnapshot)
        }
      } catch {
        if (mine !== request) return
        failures++
        setLink('falha')
        wait = Math.max(Number.isFinite(wait) ? wait : 0, Math.min(USAGE_POLL_MS * 2 ** failures, USAGE_POLL_MAX_BACKOFF_MS))
      } finally {
        clearTimeout(limit)
      }
      plan(wait)
    }

    const onVisibility = () => {
      if (stopped) return
      clearTimeout(timer)
      if (document.visibilityState === 'visible') {
        void poll()
      } else {
        request?.abort()
        request = null
        setLink('pausa')
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    const clock = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (skew.current === null) {
        setNowMs((prev) => prev + 1000)
      } else {
        setNowMs(Date.now() + skew.current)
      }
    }, 1000)

    if (document.visibilityState === 'visible') {
      void poll()
    } else {
      setLink('pausa')
    }

    return () => {
      stopped = true
      request?.abort()
      request = null
      clearTimeout(timer)
      clearInterval(clock)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [endpoint, includeHistory, take])

  return { snapshot, link, nowMs }
}
