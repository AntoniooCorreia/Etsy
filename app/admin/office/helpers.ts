import { STATE_LABEL, type ShownPresence } from '@/lib/team-shared'
import { REST_LABEL, restOf } from './rest'
import type { OfficeData } from './types'

export const fmtEur = (n: number) => Number(n).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
export const fmtNum = (n: number) => Number(n).toLocaleString('pt-PT')

/** A frase por cima da pessoa. "slot" é o turno de descanso atual (rest.ts). */
export function bubbleText(p: ShownPresence, d: OfficeData, slot: number) {
  const resting = p.signal === 'descanso'
  if (!resting && !d.tokens[p.agent]) return 'Sem ligação (sem token)'
  if (d.paused || !d.enabled[p.agent]) return 'Em pausa na sala'
  if (resting) return REST_LABEL[restOf(p.agent, slot)] + (p.task ? ` · ${p.task}` : '')
  return p.task ? `${STATE_LABEL[p.state]}: ${p.task}` : STATE_LABEL[p.state]
}

