'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ApprovalDecision, TradingSnapshot } from '@/lib/trading-activity-shared'

export type TradingLinkState = 'ao_vivo' | 'a_atualizar' | 'espera' | 'falha'

const POLL_MS = 30_000
const IDLE_MS = 5 * 60_000
const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/**
 * Mantém a atividade do piso Trading sincronizada com o Claude Auto trading (Bottrading).
 * Polling leve de 30 em 30 s apenas enquanto o separador está visível e ativo (pausa após 5 min sem atividade).
 */
export function useTradingLive(initial: TradingSnapshot) {
  const [data, setData] = useState<TradingSnapshot>(initial)
  const [link, setLink] = useState<TradingLinkState>(initial.source === 'indisponivel' ? 'falha' : 'ao_vivo')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const mounted = useRef(true)

  const pull = useCallback(async (fresh = false) => {
    setLink((cur) => (cur === 'espera' ? cur : 'a_atualizar'))
    try {
      const res = await fetch(`/api/admin/trading/atividade${fresh ? '?fresco=1' : ''}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const next = (await res.json()) as TradingSnapshot
      if (!mounted.current) return
      setData(next)
      setLink(next.source === 'indisponivel' ? 'falha' : 'ao_vivo')
      setActionError(null)
    } catch {
      if (!mounted.current) return
      setLink('falha')
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    let pollTimer: ReturnType<typeof setInterval> | undefined
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    let lastActive = Date.now()

    const stop = () => {
      if (pollTimer) clearInterval(pollTimer)
      pollTimer = undefined
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = undefined
    }
    const pause = () => {
      stop()
      setLink('espera')
    }
    const armIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      const left = lastActive + IDLE_MS - Date.now()
      if (left <= 0) pause()
      else idleTimer = setTimeout(armIdle, left)
    }
    const start = () => {
      stop()
      lastActive = Date.now()
      pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') void pull(false)
      }, POLL_MS)
      armIdle()
    }
    const onActivity = () => {
      lastActive = Date.now()
      if (!pollTimer && document.visibilityState === 'visible') {
        start()
        void pull(false)
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        start()
        void pull(false)
      } else {
        pause()
      }
    }

    if (typeof document !== 'undefined') {
      if (document.visibilityState === 'visible') start()
      else setLink('espera')
      document.addEventListener('visibilitychange', onVisibility)
      for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true })
    }

    return () => {
      mounted.current = false
      stop()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
        for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity)
      }
    }
  }, [pull])

  const decide = useCallback(async (itemId: string, decisao: Exclude<ApprovalDecision, 'pendente'>, nota?: string) => {
    setBusyId(itemId)
    setActionError(null)
    try {
      const res = await fetch('/api/admin/trading/atividade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'decidir', itemId, decisao, nota: nota?.trim() || undefined }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error || 'Não consegui gravar a decisão.')
      if (mounted.current) {
        setData(body as TradingSnapshot)
        setLink('ao_vivo')
      }
    } catch (e) {
      if (mounted.current) setActionError(e instanceof Error ? e.message : 'Erro ao gravar decisão.')
    } finally {
      if (mounted.current) setBusyId(null)
    }
  }, [])

  const toggleMeeting = useCallback(async (ativa: boolean) => {
    setBusyId('__reuniao__')
    setActionError(null)
    try {
      const res = await fetch('/api/admin/trading/atividade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'reuniao', ativa, minutos: 20 }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error || 'Não consegui atualizar a reunião.')
      if (mounted.current) {
        setData(body as TradingSnapshot)
        setLink('ao_vivo')
      }
    } catch (e) {
      if (mounted.current) setActionError(e instanceof Error ? e.message : 'Erro ao alternar reunião.')
    } finally {
      if (mounted.current) setBusyId(null)
    }
  }, [])

  return { data, link, busyId, actionError, refresh: () => pull(true), decide, toggleMeeting }
}
