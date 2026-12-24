import { currentAlura } from './alura'
import { db } from './db'
import { callsToday, geminiMode } from './gemini'
import {
  USAGE_SERVER_CACHE_MS,
  buildUsageSnapshot,
  type ApiUsage,
  type NewRecord,
  type UsageLiveSnapshot,
  type UsageRecord,
} from './usage-shared'

/** Uso das subscrições: registos (shop.usage_records) e o contador automático da API do Gemini. Só servidor, sem chamadas a modelos de IA. */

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

/** Grava um registo de usage e invalida a cache partilhada do servidor. */
export async function addUsageRecord(r: NewRecord, recordedBy: 'muse' | 'antonio' = 'antonio'): Promise<UsageRecord> {
  const { data, error } = await db()
    .from('usage_records')
    .insert({ ...r, recorded_by: recordedBy })
    .select('*')
    .single()
  if (error) throw error
  invalidateUsageCache()
  return data as UsageRecord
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

/** Leitura direta da base de dados (sem cache). Nunca chama IA. */
export async function fetchUsageSnapshotUncached(options: { includeHistory?: boolean; now?: Date } = {}): Promise<UsageLiveSnapshot> {
  const now = options.now ?? new Date()
  const includeHistory = !!options.includeHistory
  const [recordsRes, apiRes, aluraRes, historyRes] = await Promise.all([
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
    currentAlura(now)
      .then((data) => ({ data, error: false as const }))
      .catch((e) => {
        console.error('usage: leitura do Alura falhou', e)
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
    alura: aluraRes.data,
    aluraError: aluraRes.error,
    ...(includeHistory ? { history: historyRes.data ?? null, historyError: historyRes.error } : {}),
    serverNow: now.toISOString(),
  })
}

type CacheKey = 'base' | 'history'
type CacheSlot = { snapshot: UsageLiveSnapshot; readAtMs: number }

/**
 * Cache partilhada no servidor (~15 s) com deduplicação de pedidos em curso.
 * Protege a quota do Supabase (~4 leituras/min por instância independentemente de viewers/polling)
 * mantendo serverNow com a hora real da leitura na BD (sem fingir frescura).
 */
export function createUsageSnapshotCache(
  loader: (options: { includeHistory: boolean; now: Date }) => Promise<UsageLiveSnapshot>,
  ttlMs = USAGE_SERVER_CACHE_MS,
) {
  const slots: Partial<Record<CacheKey, CacheSlot>> = {}
  const inFlight: Partial<Record<CacheKey, Promise<UsageLiveSnapshot>>> = {}
  let generation = 0

  const invalidate = () => {
    generation++
    delete slots.base
    delete slots.history
  }

  const get = async (options: { includeHistory?: boolean; now?: Date } = {}): Promise<UsageLiveSnapshot> => {
    const includeHistory = !!options.includeHistory
    const now = options.now ?? new Date()
    const nowMs = now.getTime()
    const key: CacheKey = includeHistory ? 'history' : 'base'

    const cached = slots[key]
    if (cached && nowMs - cached.readAtMs < ttlMs) {
      return cached.snapshot
    }

    const pending = inFlight[key]
    if (pending) {
      return pending
    }

    const myGen = generation
    const promise = loader({ includeHistory, now })
      .then((snap) => {
        if (myGen === generation && !snap.recordsError && !snap.apiError && !snap.aluraError && !snap.historyError) {
          const readAtMs = Date.parse(snap.serverNow)
          const stamp = Number.isNaN(readAtMs) ? nowMs : readAtMs
          slots[key] = { snapshot: snap, readAtMs: stamp }
          if (includeHistory) {
            slots.base = {
              snapshot: buildUsageSnapshot({
                records: snap.records,
                recordsError: snap.recordsError,
                api: snap.api,
                apiError: snap.apiError,
                alura: snap.alura,
                aluraError: snap.aluraError,
                serverNow: snap.serverNow,
              }),
              readAtMs: stamp,
            }
          }
        }
        return snap
      })
      .finally(() => {
        if (inFlight[key] === promise) delete inFlight[key]
      })

    inFlight[key] = promise
    return promise
  }

  return { get, invalidate }
}

const serverCache = createUsageSnapshotCache(fetchUsageSnapshotUncached, USAGE_SERVER_CACHE_MS)

export function invalidateUsageCache(): void {
  serverCache.invalidate()
}

/** Leitura leve com cache partilhada (~15 s) e deduplicação no servidor. Nunca chama IA. */
export async function readUsageSnapshot(options: { includeHistory?: boolean; now?: Date } = {}): Promise<UsageLiveSnapshot> {
  return serverCache.get(options)
}
