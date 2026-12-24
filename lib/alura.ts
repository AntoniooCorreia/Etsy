import { z } from 'zod'
import { db } from './db'
import { ALURA_PLANS, aluraUsage, type AluraReading, type AluraUsage } from './alura-shared'

/**
 * Usage do Alura. Só servidor e só operações grátis (0 créditos): GET /v1/usage e GET /v1/me.
 * Com ALURA_API_KEY o motor lê sozinho; sem ela, ou se a leitura falhar, vale o último registo de shop.alura_usage.
 */

const API = 'https://api.alura.io/v1'
const OK_MS = 5 * 60e3
const FAIL_MS = 60e3
const TIMEOUT_MS = 5_000

const planSchema = z.enum(ALURA_PLANS)
const usageSchema = z.object({ plan: planSchema, credits: z.object({ allowance: z.number().int().positive(), used: z.number().int().min(0) }) })
const meSchema = z.object({ workspace: z.object({ name: z.string().trim().min(1).max(120) }) })

/** Lê a API do Alura com cache própria, para não a chamar a cada atualização do painel. null = sem chave ou falhou. */
export function createAluraReader(fetcher: typeof fetch = (...a) => fetch(...a), key: () => string | undefined = () => process.env.ALURA_API_KEY) {
  let last: { at: number; reading: AluraReading | null } | null = null
  let pending: Promise<AluraReading | null> | null = null

  const get = async (path: string, token: string) => {
    const res = await fetcher(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`${path.split('?')[0]} respondeu ${res.status}`)
    return res.json()
  }

  return async function read(now = new Date()): Promise<AluraReading | null> {
    const token = key()?.trim()
    if (!token) return null
    if (last && now.getTime() - last.at < (last.reading ? OK_MS : FAIL_MS)) return last.reading
    pending ??= (async () => {
      let reading: AluraReading | null = null
      try {
        const [usage, me] = await Promise.all([
          get('/usage?fields=plan,credits', token).then((b) => usageSchema.parse(b)),
          // só o nome do workspace; se falhar, fica o último registado
          get('/me?fields=workspace', token).then((b) => meSchema.parse(b)).catch(() => null),
        ])
        reading = {
          plan: usage.plan,
          allowance: usage.credits.allowance,
          used: usage.credits.used,
          workspace: me?.workspace.name ?? null,
          renews_on: null,
          method: 'automatico',
          observed_at: now.toISOString(),
          source: 'API do Alura',
        }
      } catch (e) {
        console.error('alura: leitura automática falhou', e instanceof Error ? e.message.slice(0, 200) : 'erro')
      }
      last = { at: now.getTime(), reading }
      return reading
    })().finally(() => {
      pending = null
    })
    return pending
  }
}
const readApi = createAluraReader()

const COLS = 'plan, allowance, used, workspace, renews_on, method, observed_at, source'

/** Última leitura, com o workspace e a renovação da última leitura que os disse. */
export async function currentAlura(now = new Date(), api: (now?: Date) => Promise<AluraReading | null> = readApi): Promise<AluraUsage | null> {
  const latest = (filled?: 'workspace' | 'renews_on') => {
    const q = db().from('alura_usage').select(COLS)
    return (filled ? q.not(filled, 'is', null) : q).order('id', { ascending: false }).limit(1)
  }
  const [live, ...rows] = await Promise.all([api(now), latest(), latest('workspace'), latest('renews_on')])
  const stored = rows.flatMap((r) => {
    if (r.error) throw r.error
    return (r.data ?? []) as AluraReading[]
  })
  return aluraUsage(live ? [live, ...stored] : stored)
}

/* ---------------- registo pelos agentes (Sala) ---------------- */

const line = (min: number, max: number) => z.string().transform((s) => s.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()).pipe(z.string().min(min).max(max))
const realDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
export const aluraInputSchema = z
  .object({
    plan: planSchema,
    allowance: z.number().int().positive().max(10_000_000),
    used: z.number().int().min(0).max(10_000_000),
    workspace: line(1, 120).optional(),
    renews_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(realDay, 'data inexistente').optional(),
    method: z.enum(['conector', 'verificado']),
    source: line(2, 200),
  })
  .strict()
export type AluraInput = z.infer<typeof aluraInputSchema>

export async function addAluraUsage(input: AluraInput, recordedBy: 'muse' | 'claude', now = new Date()): Promise<AluraReading> {
  const { data, error } = await db()
    .from('alura_usage')
    .insert({ ...input, observed_at: now.toISOString(), recorded_by: recordedBy })
    .select(COLS)
    .single()
  if (error) throw error
  return data as AluraReading
}
