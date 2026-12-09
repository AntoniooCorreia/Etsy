'use client'

import { useFormStatus } from 'react-dom'

/** Botão de formulário que mostra que está a trabalhar (os envios para o Etsy demoram ~15 s). */
export function Submit({ children, pending, className = 'btn', disabled }: { children: React.ReactNode; pending: string; className?: string; disabled?: boolean }) {
  const { pending: busy } = useFormStatus()
  return (
    <button className={className} disabled={disabled || busy} aria-busy={busy}>
      {busy ? <><span className="spinner" aria-hidden /> {pending}</> : children}
    </button>
  )
}
