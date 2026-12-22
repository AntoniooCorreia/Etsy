import type { Agent, ShownPresence } from '@/lib/team-shared'
import type { UsageBoard } from '@/lib/usage-shared'
import type { AgentJobs } from './jobs'

/** O que o servidor entrega à cena do Office (2D ou 3D). Tudo vem de dados reais. */
export type OfficeData = {
  presence: ShownPresence[]
  /** o agente tem token configurado no servidor (sem token não consegue falar nem mudar de estado) */
  tokens: Record<Agent, boolean>
  /** chamadas por atender (menções em mensagens de profundidade 0, últimos 7 dias) */
  calls: Record<Agent, number>
  /** trabalhos de cada agente (abrem ao clicar na frase por cima da pessoa) */
  jobs: Record<Agent, AgentJobs>
  paused: boolean
  enabled: Record<Agent, boolean>
  /** KPIs da loja (dash_overview); null se a leitura falhar */
  kpis: { sales30: number; revenue30: number; active: number; views7: number; favs7: number; syncedAt: string | null } | null
  /** quadro da sala Usage; null se a leitura falhar */
  usage: UsageBoard | null
  /** hora do servidor quando a página foi gerada (ISO) */
  now: string
}

/** A parte que chega em tempo real: estados, trabalhos e pausa da sala. */
export type TeamLive = Pick<OfficeData, 'presence' | 'jobs' | 'tokens' | 'calls' | 'paused' | 'enabled' | 'now'>
