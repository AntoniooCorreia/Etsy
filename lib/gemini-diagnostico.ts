import { db } from './db'
import { env } from './env'
import { GEMINI_MODEL, GeminiError, apiReason, postGemini, readUsage, type CallOptions } from './gemini'
import { TASK_MAX_OUTPUT_TOKENS } from './gemini-spec'
import { lisbonParts } from './team'

/**
 * Diagnóstico da ligação ao Gemini com a chave já configurada: diz se um erro é da chave, da quota,
 * da faturação ou da Google. Só servidor.
 *
 *   1. listar os modelos: não gera texto nem gasta tokens, mas exige uma chave válida
 *   2. um pedido curto ao modelo em uso com a configuração das tarefas (raciocínio médio, JSON, saída longa)
 *   3. só se esse der 5xx: um pedido mínimo ao mesmo modelo, para ver se o problema é da configuração
 *
 * Os passos 2 e 3 gastam o teto diário normal (shop.gemini_reserve) e cada um corre no máximo uma vez por dia.
 * Os textos são fixos: nada vem de fora. A chave nunca sai: só os 4 últimos caracteres.
 */

const MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'
const TIMEOUT_MS = 30_000
const PROMPT = 'Responde só: ok'
// a tabela só aceita "AAAA-MM-DD chamada <uuid>"; ids fixos = uma vez por dia cada
const SLOT = { tarefa: 'd1a90000-0000-4000-8000-000000000003', comparacao: 'd1a90000-0000-4000-8000-000000000004' }

export type Probe = {
  teste: string; modelo: string | null; inicio: string; latencia_ms: number; http: number | null
  /** só em erro: código, estado e mensagem da Google, sem a chave e sem números de projeto completos */
  erro: { code: unknown; status: unknown; message: string; details: string | null } | null
  tokens: ReturnType<typeof readUsage> | null
  /** pedidos HTTP feitos: mais de 1 = houve repetição por 503 */
  tentativas: number
}

export type DiagDeps = {
  key: () => string
  now: () => Date
  fetchFn: typeof fetch
  sleep?: CallOptions['sleep']
  reserve: (key: string) => Promise<{ ok: true; id: string } | { ok: false; motivo: string }>
  finish: (id: string, error: string | null, metrics: Record<string, unknown>) => Promise<void>
}

const realDeps: DiagDeps = {
  key: env.geminiKey,
  now: () => new Date(),
  fetchFn: (...a) => fetch(...a),
  reserve: async (key) => {
    const { data, error } = await db().rpc('gemini_reserve', { p_meeting: key })
    if (error) throw error
    return data
  },
  finish: async (id, code, metrics) => {
    const { error } = await db().rpc('gemini_finish', { p_id: id, p_error: code, p_metrics: metrics })
    if (error) throw error
  },
}

/** Tira a chave (e qualquer coisa com forma de chave) e deixa só os 4 últimos algarismos dos números de projeto. */
export function mask(text: string, key: string): string {
  return (key ? text.replaceAll(key, '[chave]') : text)
    .replace(/AIza[\w-]{10,}|AQ\.[\w.-]{10,}/g, '[chave]')
    .replace(/\d{5,}(\d{4})(?!\d)/g, '…$1')
}

type Sent = { status: number; raw: string; attempts: number }

async function probe(teste: string, modelo: string | null, send: () => Promise<Sent>, key: string, d: DiagDeps): Promise<{ p: Probe; raw: string }> {
  const at = d.now()
  let http: number | null = null
  let raw = ''
  let tentativas = 1
  let erro: Probe['erro'] = null
  try {
    const r = await send()
    http = r.status
    raw = r.raw
    tentativas = r.attempts
    if (http < 200 || http > 299) {
      let e: { code?: unknown; status?: unknown; message?: unknown; details?: unknown } = {}
      try {
        e = JSON.parse(raw)?.error ?? {}
      } catch {
        e = { message: raw }
      }
      const clip = (v: unknown) => mask(typeof v === 'string' ? v : JSON.stringify(v), key).slice(0, 1500)
      erro = { code: e.code ?? null, status: e.status ?? null, message: clip(e.message ?? ''), details: e.details ? clip(e.details) : null }
    }
  } catch (e) {
    const timeout = e instanceof GeminiError ? e.code === 'timeout' : (e as Error)?.name === 'TimeoutError'
    if (e instanceof GeminiError) tentativas = e.metrics?.attempts ?? 1
    erro = { code: null, status: null, message: timeout ? `sem resposta em ${TIMEOUT_MS / 1000} s` : 'falha de rede', details: null }
  }
  return { p: { teste, modelo, inicio: at.toISOString(), latencia_ms: d.now().getTime() - at.getTime(), http, erro, tokens: http === 200 && modelo ? readUsage(raw) : null, tentativas }, raw }
}

export async function diagnose(d: DiagDeps = realDeps) {
  const key = d.key()
  if (!key) return { ok: false as const, error: 'Falta a GEMINI_API_KEY no servidor.' }
  const testes: Probe[] = []
  const notas: string[] = []

  const list = await probe('listar modelos', null, async () => {
    const res = await d.fetchFn(MODELS_URL, { method: 'GET', headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-store' })
    return { status: res.status, raw: await res.text(), attempts: 1 }
  }, key, d)
  testes.push(list.p)
  let models: string[] = []
  try {
    models = (JSON.parse(list.raw)?.models ?? []).map((m: { name?: string }) => String(m.name).replace(/^models\//, ''))
  } catch {}

  const generate = async (slot: keyof typeof SLOT, teste: string, config: Record<string, unknown>) => {
    const r = await d.reserve(`${lisbonParts(d.now()).date} chamada ${SLOT[slot]}`)
    if (!r.ok) {
      notas.push(`${teste}: não corrido (${r.motivo})`)
      return null
    }
    const { p, raw } = await probe(teste, GEMINI_MODEL, () => postGemini({ input: PROMPT, ...config }, key, { fetchFn: d.fetchFn, sleep: d.sleep, timeoutMs: TIMEOUT_MS }), key, d)
    testes.push(p)
    const code = p.http === 200 ? null : ['diag', p.http ?? 'rede', apiReason(raw)].filter(Boolean).join('_').slice(0, 40)
    await d.finish(r.id, code, { model: GEMINI_MODEL, latency_ms: p.latencia_ms, ...p.tokens }).catch(() => notas.push('registo da chamada não fechado'))
    return p
  }

  const task = await generate('tarefa', 'configuração das tarefas', {
    generation_config: { max_output_tokens: TASK_MAX_OUTPUT_TOKENS, thinking_level: 'medium' },
    response_format: { type: 'text', mime_type: 'application/json', schema: { type: 'object', properties: { resposta: { type: 'string' } }, required: ['resposta'] } },
  })
  if (task && (task.http ?? 0) >= 500) {
    await generate('comparacao', 'pedido mínimo', { generation_config: { max_output_tokens: 256, thinking_level: 'low' } })
  }
  return {
    ok: true as const,
    chave: `••••${key.slice(-4)}`,
    modelo_em_uso: GEMINI_MODEL,
    modelos_listados: models.length,
    modelos_flash: models.filter((m) => /^gemini-.*flash/.test(m)),
    modelo_em_uso_listado: models.includes(GEMINI_MODEL),
    testes,
    notas,
  }
}
