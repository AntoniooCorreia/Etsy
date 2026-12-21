'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/**
 * Atualiza a página sozinha enquanto "active" (por omissão a cada 3 s, para os envios a decorrer).
 * Não atualiza com o separador escondido, para não gastar pedidos.
 */
export function LiveRefresh({ active, interval = 3000 }: { active: boolean; interval?: number }) {
  const router = useRouter()
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, interval)
    return () => clearInterval(t)
  }, [active, interval, router])
  return null
}
