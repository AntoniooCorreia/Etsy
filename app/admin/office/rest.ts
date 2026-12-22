import { AGENTS, type Agent } from '@/lib/team-shared'

/**
 * O que faz no lounge quem não está a trabalhar: sentado no sofá, a passear ou numa pausa de pé (esticar-se, acenar).
 * Muda de 2 em 2 minutos e, no mesmo instante, cada agente faz uma coisa diferente: ninguém fica no lugar de outro.
 */
export const REST_KINDS = ['sofa', 'passeio', 'pausa'] as const
export type Rest = (typeof REST_KINDS)[number]
export const REST_MS = 2 * 60_000

export const REST_LABEL: Record<Rest, string> = {
  sofa: 'A descansar no sofá',
  passeio: 'A descansar a passear',
  pausa: 'A descansar de pé',
}

export const restSlot = (ms: number) => Math.floor(ms / REST_MS)
export const restOf = (agent: Agent, slot: number): Rest => REST_KINDS[(slot + AGENTS.indexOf(agent)) % REST_KINDS.length]
