import { z } from 'zod'
import { getSetting, setSetting } from './db'
import {
  APPROVAL_DECISIONS,
  TRADER_IDS,
  TRADER_LOCATIONS,
  TRADER_STATES,
  buildTradingSnapshot,
  type ApprovalDecision,
  type ApprovalKind,
  type BotAccountRow,
  type BotAgentLogRow,
  type BotJournalRow,
  type BotLiveState,
  type BotPauseRow,
  type BotPositionRow,
  type BotPriceState,
  type BotRankingEntry,
  type BotRawData,
  type BotRunRow,
  type CustomApprovalProposal,
  type TraderId,
  type TraderLocation,
  type TraderState,
  type TradingOverrideStore,
  type TradingSnapshot,
  type WorkerTraderId,
} from './trading-activity-shared'

export * from './trading-activity-shared'

const SETTINGS_KEY = 'trading_floor_activity'
const BOTTRADING_APP_URL = process.env.BOTTRADING_APP_URL || 'https://bottrading-pink.vercel.app/'
const DISCOVERY_TTL_MS = 60 * 60_000
const SNAPSHOT_TTL_MS = 20_000
const DEFAULT_OVERRIDE_TTL_MIN = 45
const FETCH_TIMEOUT_MS = 8_000

type EndpointCfg = { url: string; key: string; discoveredAt: number }
let endpointCache: EndpointCfg | null = null
let snapshotCache: { data: TradingSnapshot; at: number } | null = null

export function invalidateTradingCache() {
  snapshotCache = null
}

/**
 * Resolve o endpoint público de leitura do Bottrading (Claude Auto trading).
 * Usa BOTTRADING_SUPABASE_URL + BOTTRADING_SUPABASE_ANON_KEY quando configurados;
 * caso contrário descobre-os automaticamente a partir da página pública bottrading-pink.vercel.app (cache 1h).
 */
async function resolveBottradingEndpoint(): Promise<{ url: string; key: string } | null> {
  const envUrl = process.env.BOTTRADING_SUPABASE_URL?.trim()
  const envKey = process.env.BOTTRADING_SUPABASE_ANON_KEY?.trim()
  if (envUrl && envKey) return { url: envUrl.replace(/\/+$/, ''), key: envKey }

  if (endpointCache && Date.now() - endpointCache.discoveredAt < DISCOVERY_TTL_MS) {
    return { url: endpointCache.url, key: endpointCache.key }
  }
  try {
    const res = await fetch(BOTTRADING_APP_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const html = await res.text()
    const urlMatch = html.match(/https:\/\/[a-z0-9-]+\.supabase\.co/)
    const keyMatch = html.match(/(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sb_publishable_[A-Za-z0-9_-]+)/)
    if (!urlMatch || !keyMatch) return null
    endpointCache = { url: urlMatch[0], key: keyMatch[0], discoveredAt: Date.now() }
    return { url: endpointCache.url, key: endpointCache.key }
  } catch (e) {
    console.error('trading: falha ao descobrir endpoint Bottrading', e)
    return null
  }
}

async function btQuery<T>(ep: { url: string; key: string }, path: string): Promise<T> {
  const res = await fetch(`${ep.url}/rest/v1/${path}`, {
    headers: {
      apikey: ep.key,
      Authorization: `Bearer ${ep.key}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Bottrading HTTP ${res.status} em ${path.split('?')[0]}`)
  return (await res.json()) as T
}

const STATE_KEYS = ['nq_live', 'nas_live', 'nas_live_731', 'nas_px', 'nas_px_731', 'nas_host', 'ranking'] as const

type StateRow<T = unknown> = { key: string; value: T; updated_at: string }

/** Lê os dados reais ao vivo do Bottrading / Claude Auto trading (somente leitura, com tolerância a falhas parciais). */
export async function fetchBottradingRaw(): Promise<BotRawData> {
  const empty: BotRawData = {
    ok: false,
    error: null,
    runs: [],
    agentLog: [],
    accounts: [],
    positions: [],
    journal: [],
    pauses: [],
    nqLive: null,
    nasLive: null,
    nasLive731: null,
    nasPx: null,
    nasPx731: null,
    nasHost: null,
    ranking: null,
  }
  const ep = await resolveBottradingEndpoint()
  if (!ep) return { ...empty, error: 'Não foi possível contactar o painel Bottrading.' }

  const stateIn = `(${STATE_KEYS.map((k) => `"${k}"`).join(',')})`
  const results = await Promise.allSettled([
    btQuery<BotRunRow[]>(ep, 'runs?select=id,variant,period,verdict,pooled,created_at&order=created_at.desc&limit=40'),
    btQuery<BotAgentLogRow[]>(ep, 'agent_log?select=id,at,kind,message,details&order=at.desc&limit=30'),
    btQuery<BotAccountRow[]>(ep, 'paper_account?select=id,name,venue,balance,start_balance,last_run&order=id.asc'),
    btQuery<BotPositionRow[]>(ep, 'paper_positions?select=id,account,coin,strategy,status,entry_time,entry_price,stop,risk_eur,pnl_eur,r,side&order=id.desc&limit=20'),
    btQuery<BotJournalRow[]>(ep, 'paper_journal?select=id,at,account,coin,strategy,r,pnl,causa,porque,licao,estado&order=id.desc&limit=10'),
    btQuery<BotPauseRow[]>(ep, 'paper_pause?select=*'),
    btQuery<StateRow[]>(ep, `state?select=key,value,updated_at&key=in.${encodeURIComponent(stateIn)}`),
  ])

  const okCount = results.filter((r) => r.status === 'fulfilled').length
  if (okCount === 0) {
    return { ...empty, error: 'O servidor Bottrading não respondeu a tempo.' }
  }

  const take = <T>(idx: number, fallback: T): T => (results[idx].status === 'fulfilled' ? (results[idx] as PromiseFulfilledResult<T>).value : fallback)
  const states = take<StateRow[]>(6, [])
  const byKey = new Map<string, StateRow>()
  for (const s of states) byKey.set(s.key, s)
  const pickState = <T>(k: string) => {
    const row = byKey.get(k)
    return row ? { value: row.value as T, updated_at: row.updated_at } : null
  }

  return {
    ok: true,
    partial: okCount < results.length,
    error: null,
    runs: take<BotRunRow[]>(0, []),
    agentLog: take<BotAgentLogRow[]>(1, []),
    accounts: take<BotAccountRow[]>(2, []),
    positions: take<BotPositionRow[]>(3, []),
    journal: take<BotJournalRow[]>(4, []),
    pauses: take<BotPauseRow[]>(5, []),
    nqLive: pickState<BotLiveState>('nq_live'),
    nasLive: pickState<BotLiveState>('nas_live'),
    nasLive731: pickState<BotLiveState>('nas_live_731'),
    nasPx: pickState<BotPriceState>('nas_px'),
    nasPx731: pickState<BotPriceState>('nas_px_731'),
    nasHost: pickState<{ log?: string }>('nas_host'),
    ranking: pickState<{ top?: BotRankingEntry[] }>('ranking'),
  }
}

export async function readTradingOverrides(): Promise<TradingOverrideStore | null> {
  try {
    const raw = await getSetting<TradingOverrideStore>(SETTINGS_KEY)
    return raw && typeof raw === 'object' ? raw : null
  } catch (e) {
    console.error('trading: falha ao ler trading_floor_activity', e)
    return null
  }
}

async function writeTradingOverrides(store: TradingOverrideStore): Promise<void> {
  await setSetting(SETTINGS_KEY, store)
  invalidateTradingCache()
}

/** Snapshot completo ao vivo do Piso 2 (com cache em memória de 20 s para proteger quotas). */
export async function getTradingSnapshot(fresh = false): Promise<TradingSnapshot> {
  const now = new Date()
  if (!fresh && snapshotCache && now.getTime() - snapshotCache.at < SNAPSHOT_TTL_MS) {
    return snapshotCache.data
  }
  const [raw, overrides] = await Promise.all([fetchBottradingRaw(), readTradingOverrides()])
  const snap = buildTradingSnapshot(raw, overrides, now)
  snapshotCache = { data: snap, at: now.getTime() }
  return snap
}

/* ---------------- escrita: decisões do Maurício & atualizações do Claude Auto trading ---------------- */

export const decisionSchema = z
  .object({
    acao: z.literal('decidir'),
    itemId: z.string().trim().min(1).max(120),
    decisao: z.enum(['aprovado', 'cortado', 'revisao']),
    nota: z.string().trim().max(400).optional(),
  })
  .strict()

export const meetingToggleSchema = z
  .object({
    acao: z.literal('reuniao'),
    ativa: z.boolean(),
    minutos: z.number().int().min(5).max(90).optional(),
  })
  .strict()

export const adminTradingActionSchema = z.discriminatedUnion('acao', [decisionSchema, meetingToggleSchema])

export const agentTradingUpdateSchema = z
  .object({
    trader: z.enum(TRADER_IDS).optional(),
    estado: z.enum(TRADER_STATES).optional(),
    tarefa: z.string().trim().min(1).max(160).optional(),
    detalhe: z.string().trim().max(400).optional(),
    sala: z.enum(TRADER_LOCATIONS).optional(),
    ttlMin: z.number().int().min(5).max(240).optional(),
    proposta: z
      .object({
        id: z.string().trim().min(1).max(100),
        titulo: z.string().trim().min(1).max(140),
        dono: z.enum(['rafael', 'ines', 'tomas'] as [WorkerTraderId, ...WorkerTraderId[]]),
        tipo: z.enum(['estrategia', 'backtest', 'risco', 'trade'] as [ApprovalKind, ...ApprovalKind[]]),
        resumo: z.string().trim().min(1).max(400),
        metricas: z.string().trim().max(200).optional(),
      })
      .strict()
      .optional(),
    decisao: z
      .object({
        itemId: z.string().trim().min(1).max(120),
        estado: z.enum(['aprovado', 'cortado', 'revisao'] as [Exclude<ApprovalDecision, 'pendente'>, ...Exclude<ApprovalDecision, 'pendente'>[]]),
        nota: z.string().trim().max(400).optional(),
      })
      .strict()
      .optional(),
    reuniao: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) => !!(d.trader || d.proposta || d.decisao || d.reuniao !== undefined),
    'Envia pelo menos trader+estado+tarefa, proposta, decisao ou reuniao.',
  )

export async function recordTradingDecision(input: {
  itemId: string
  decision: Exclude<ApprovalDecision, 'pendente'>
  note?: string | null
  by: 'mauricio' | 'antonio' | 'claude'
  now?: Date
}): Promise<TradingOverrideStore> {
  const now = input.now ?? new Date()
  const cur = (await readTradingOverrides()) ?? {}
  const next: TradingOverrideStore = {
    ...cur,
    approvals: {
      ...(cur.approvals ?? {}),
      [input.itemId]: {
        decision: input.decision,
        note: input.note?.trim() || null,
        by: input.by,
        at: now.toISOString(),
      },
    },
  }
  await writeTradingOverrides(next)
  return next
}

export async function toggleTradingMeeting(active: boolean, minutes = 20, now = new Date()): Promise<TradingOverrideStore> {
  const cur = (await readTradingOverrides()) ?? {}
  const next: TradingOverrideStore = {
    ...cur,
    meetingActiveUntil: active ? new Date(now.getTime() + minutes * 60_000).toISOString() : null,
  }
  await writeTradingOverrides(next)
  return next
}

export async function applyAgentTradingUpdate(
  by: 'claude' | 'muse' | 'gemini',
  input: z.infer<typeof agentTradingUpdateSchema>,
  now = new Date(),
): Promise<TradingOverrideStore> {
  const cur = (await readTradingOverrides()) ?? {}
  const next: TradingOverrideStore = {
    traders: { ...(cur.traders ?? {}) },
    approvals: { ...(cur.approvals ?? {}) },
    customApprovals: [...(cur.customApprovals ?? [])],
    meetingActiveUntil: cur.meetingActiveUntil ?? null,
  }

  if (input.trader) {
    const ttlMin = input.ttlMin ?? DEFAULT_OVERRIDE_TTL_MIN
    const state: TraderState = input.estado ?? 'a_trabalhar'
    const task = input.tarefa?.trim() || (state === 'descanso' ? 'Em pausa' : 'Atividade em curso')
    next.traders![input.trader] = {
      state,
      task,
      detail: input.detalhe?.trim() || null,
      location: (input.sala as TraderLocation | undefined) ?? null,
      by,
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMin * 60_000).toISOString(),
    }
  }

  if (input.proposta) {
    const prop: CustomApprovalProposal = {
      id: input.proposta.id,
      title: input.proposta.titulo,
      owner: input.proposta.dono,
      kind: input.proposta.tipo,
      summary: input.proposta.resumo,
      metrics: input.proposta.metricas ?? null,
      at: now.toISOString(),
    }
    next.customApprovals = [prop, ...(next.customApprovals ?? []).filter((p) => p.id !== prop.id)].slice(0, 12)
  }

  if (input.decisao) {
    next.approvals![input.decisao.itemId] = {
      decision: input.decisao.estado,
      note: input.decisao.nota?.trim() || null,
      by: by === 'muse' ? 'mauricio' : 'claude',
      at: now.toISOString(),
    }
  }

  if (input.reuniao !== undefined) {
    next.meetingActiveUntil = input.reuniao ? new Date(now.getTime() + 25 * 60_000).toISOString() : null
  }

  await writeTradingOverrides(next)
  return next
}

export { APPROVAL_DECISIONS, TRADER_IDS, TRADER_LOCATIONS, TRADER_STATES }
