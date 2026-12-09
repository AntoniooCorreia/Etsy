'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** Enquanto houver envios a decorrer, atualiza a página sozinha a cada 3 s. */
export function LiveRefresh({ active }: { active: boolean }) {
  const router = useRouter()
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => router.refresh(), 3000)
    return () => clearInterval(t)
  }, [active, router])
  return null
}
