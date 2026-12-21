import { STATE_LABEL, type ShownPresence } from '@/lib/team-shared'
import type { OfficeData } from './types'

export const fmtEur = (n: number) => Number(n).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
export const fmtNum = (n: number) => Number(n).toLocaleString('pt-PT')

export function bubbleText(p: ShownPresence, d: OfficeData) {
  if (!d.tokens[p.agent]) return 'Sem ligação (sem token)'
  if (d.paused || !d.enabled[p.agent]) return 'Em pausa na sala'
  if (p.signal === 'nunca') return 'Ainda não comunicou estado'
  if (p.signal === 'sem_sinal') return 'Sem sinal recente'
  return p.task ? `${STATE_LABEL[p.state]}: ${p.task}` : STATE_LABEL[p.state]
}

