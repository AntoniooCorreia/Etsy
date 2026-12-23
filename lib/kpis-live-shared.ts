import type { Board, Totals } from './kpis'
import type { Reconciliation } from './reconciliation'

/**
 * KPIs ao vivo: tipos e regras puras (sem rede nem base de dados), usadas no servidor, no browser e nos testes.
 *
 * O painel pergunta ao nosso servidor de POLL_MS em POLL_MS. O servidor só fala com o Etsy à cadência de SOURCES,
 * uma vez para todos os espectadores. Nenhum passo chama um modelo de IA.
 */

export const POLL_MS = 30_000
/** No mesmo servidor, pedidos dentro deste tempo partilham a mesma leitura da base de dados. */
export const SHARE_MS = 25_000

export const SOURCE_KEYS = ['orders', 'shop', 'tracked', 'ledger', 'listings'] as const
export type SourceKey = (typeof SOURCE_KEYS)[number]

/**
 * Cadência de cada fonte e pedidos ao Etsy por leitura. O pior caso (alguém a olhar 24 h seguidas) dá ~2 160 pedidos
 * por dia, medido em scripts/test-kpis-vivo.ts; sem ninguém a olhar são zero.
 */
export const SOURCES: Record<SourceKey, { every: number; requests: number; label: string; what: string }> = {
  orders: { every: 120, requests: 1, label: 'Encomendas e receita', what: 'só as encomendas novas ou alteradas; leitura completa de 6 em 6 horas' },
  shop: { every: 300, requests: 1, label: 'Totais da loja', what: 'favoritos da loja, vendas totais e anúncios ativos' },
  tracked: { every: 300, requests: 2, label: 'Vencedores e produtos do motor', what: 'views e favoritos de cada um. O Etsy só conta as views uma vez por dia' },
  ledger: { every: 900, requests: 1, label: 'Saldo e contas do Etsy Payments', what: 'livro de movimentos da conta de pagamentos (ledger-entries): só os movimentos novos, juntos aos do mês já guardados' },
  listings: { every: 1800, requests: 10, label: 'Views e favoritos da loja', what: 'todos os anúncios ativos. O Etsy só conta as views uma vez por dia, por isso ler mais vezes não as torna mais recentes' },
}

export type Quota = { limit: number; remaining: number }

/** Com menos de metade da quota diária abranda 4×; abaixo de 20% quase pára, para sobrar para publicar anúncios. */
export function quotaFactor(q: Quota | null): number {
  if (!q || q.limit <= 0) return 1
  const left = q.remaining / q.limit
  return left > 0.5 ? 1 : left > 0.2 ? 4 : 60
}

/** Segundos até à próxima leitura, depois de uma que correu bem. */
export function nextDelay(key: SourceKey, q: Quota | null): number {
  const { every } = SOURCES[key]
  return Math.max(every, Math.min(every * quotaFactor(q), 3600))
}

/** Segundos de espera depois de falhar: 1, 2, 4… min até 30, nunca menos do que o Etsy pedir (retry-after). */
export function backoff(failures: number, retryAfter: number | null = null): number {
  return Math.max(Math.min(60 * 2 ** (Math.max(1, failures) - 1), 1800), retryAfter ?? 0)
}

export type SourceStatus = { key: SourceKey; readAt: string | null; nextAt: string; error: string | null; every: number }
export type Freshness = 'fresco' | 'desatualizado' | 'erro' | 'sem_leitura'

/** Desatualizado = passaram mais de duas cadências (e 30 s de folga) sem uma leitura boa. */
export function freshness(s: SourceStatus, now: number): Freshness {
  if (s.error) return 'erro'
  if (!s.readAt) return 'sem_leitura'
  return now - Date.parse(s.readAt) > (s.every * 2 + 30) * 1000 ? 'desatualizado' : 'fresco'
}

export function ago(iso: string | null, now: number): string {
  if (!iso) return 'nunca'
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 60) return `há ${s} s`
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86_400) return `há ${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
  return `há ${Math.floor(s / 86_400)} dias`
}

/** Prova de um anúncio. null = a fonte não deu o número (mostra-se "indisponível", nunca 0). */
export type Winner = {
  listing_id: number
  name: string
  active: boolean
  views: number | null
  views7: number | null
  favorers: number | null
  /** artigos vendidos e encomendas nos últimos 30 dias (encomendas do Etsy); null sem ligação às encomendas */
  sales30: number | null
  orders30: number | null
  /** artigos vendidos desde sempre: cópia diária + encomendas posteriores à cópia */
  salesAll: number | null
  statsAt: string | null
  by: 'muse' | 'antonio'
  markedAt: string
  note: string | null
}

/** Ordem do quadro de vencedores: só a prova, por esta ordem. O que não se sabe fica atrás. */
export function sortWinners(rows: Winner[]): Winner[] {
  const d = (a: number | null, b: number | null) => (b ?? -1) - (a ?? -1)
  return [...rows].sort((a, b) => d(a.sales30, b.sales30) || d(a.salesAll, b.salesAll) || d(a.views, b.views) || d(a.favorers, b.favorers) || a.name.localeCompare(b.name))
}

export type Traffic = {
  /** soma dos anúncios ativos, desde que cada um existe */
  views: number
  favorers: number
  active: number
  /** diferença para a fotografia diária de `since`; null se não houver fotografia */
  week: { since: string; views: number; favorers: number } | null
}

/**
 * Saldo do livro de movimentos do Etsy Payments logo a seguir ao último movimento. É o total da conta: a API não o
 * divide em disponível e pendente, nem diz a data ou o montante da próxima transferência.
 */
export type Balance = { cents: number; currency: string; entryAt: string }

export type Live = {
  /** muda só quando muda algum número (não com a hora das leituras) */
  v: string
  now: string
  board: Board
  today: (Totals & { label: string }) | null
  shop: { favorers: number; sold: number; active: number } | null
  traffic: Traffic | null
  balance: Balance | null
  /** da receita do mês ao saldo; null enquanto faltar uma das duas leituras do Etsy */
  reconciliation: Reconciliation | null
  /** porque não há reconciliação, se as contas não fecharem */
  reconciliationError: string | null
  winners: Winner[]
  salesCopyAt: string | null
  sources: SourceStatus[]
  quota: Quota | null
}
/** Resposta quando o painel já tem os números certos: só as horas das leituras. */
export type LiveSame = Pick<Live, 'v' | 'now' | 'sources' | 'quota'> & { same: true }
