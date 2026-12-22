import { db } from './db'
import { callsToday, geminiMode } from './gemini'
import { buildUsageSnapshot, type ApiUsage, type NewRecord, type UsageLiveSnapshot, type UsageRecord } from './usage-shared'

/** Uso das subscrições: registos manuais (shop.usage_records) e o contador automático da API do Gemini. Só servidor, sem chamadas a modelos de IA. */

/** O registo que vale para cada fornecedor e período. */
export async function currentUsage(): Promise<UsageRecord[]> {
  const { data, error } = await db().from('usage_current').select('*')
  if (error) throw error
  return (data ?? []) as UsageRecord[]
}

export async function usageHistory(limit = 30): Promise<UsageRecord[]> {
  const { data, error } = await db().from('usage_records').select('*').order('id', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as UsageRecord[]
}

/** Quem chama já confirmou a sessão do António. */
export async function addUsageRecord(r: NewRecord): Promise<void> {
  const { error } = await db().from('usage_records').insert({ ...r, recorded_by: 'antonio' })
  if (error) throw error
}

/** Chamadas desta app à API do Gemini, contadas pela própria app antes de cada chamada (falhadas incluídas). */
export async function apiUsage(now = new Date()): Promise<ApiUsage> {
  const since = async (ms: number) => {
    const { count, error } = await db().from('gemini_calls').select('id', { count: 'exact', head: true }).gte('reserved_at', new Date(now.getTime() - ms).toISOString())
    if (error) throw error
    return count ?? 0
  }
  const [mode, day, last5h, last7d] = await Promise.all([geminiMode(), callsToday(), since(5 * 3600e3), since(7 * 864e5)])
  return { day, dayCap: mode.daily_cap, last5h, last7d, readAt: now.toISOString() }
}

/** Leitura leve e direta da nossa base de dados para o cartão do Office e para a sala Usage. Nunca chama IA. */
export async function readUsageSnapshot(options: { includeHistory?: boolean; now?: Date } = {}): Promise<UsageLiveSnapshot> {
  const now = options.now ?? new Date()
  const includeHistory = !!options.includeHistory
  const [recordsRes, apiRes, historyRes] = await Promise.all([
    currentUsage()
      .then((data) => ({ data, error: false as const }))
      .catch((e) => {
        console.error('usage: leitura de registos falhou', e)
        return { data: null, error: true as const }
      }),
    apiUsage(now)
      .then((data) => ({ data, error: false as const }))
      .catch((e) => {
        console.error('usage: leitura do contador Gemini falhou', e)
        return { data: null, error: true as const }
      }),
    includeHistory
      ? usageHistory()
          .then((data) => ({ data, error: false as const }))
          .catch((e) => {
            console.error('usage: leitura do histórico falhou', e)
            return { data: null, error: true as const }
          })
      : Promise.resolve({ data: undefined, error: false as const }),
  ])
  return buildUsageSnapshot({
    records: recordsRes.data,
    recordsError: recordsRes.error,
    api: apiRes.data,
    apiError: apiRes.error,
    ...(includeHistory ? { history: historyRes.data ?? null, historyError: historyRes.error } : {}),
    serverNow: now.toISOString(),
  })
}
