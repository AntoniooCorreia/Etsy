import { db } from './db'
import { env } from './env'
import { GEMINI_ENDPOINT, GEMINI_MODEL, apiReason, readUsage } from './gemini'
import { lisbonParts } from './team'

/**
 * Diagnóstico da ligação ao Gemini com a chave já configurada: diz se um erro é da chave, da quota,
 * da faturação ou da Google. Só servidor.
 *
 *   1. listar os modelos: não gera texto nem gasta tokens, mas exige uma chave válida
 *   2. um pedido mínimo ao modelo em uso
 *   3. só se fizer falta, uma comparação:
 *        o modelo falhou com 5xx → o mesmo pedido a outro modelo, com a mesma chave
 *        o modelo respondeu      → o mesmo modelo com a configuração das tarefas (raciocínio médio, JSON, saída longa)
 *
 * Os passos 2 e 3 gastam o teto diário normal (shop.gemini_reserve) e cada um corre no máximo uma vez por dia.
 * Os textos são fixos: nada vem de fora. A chave nunca sai: só os 4 últimos caracteres.
 */

/** Alternativas com nível grátis, por ordem. Usa-se a primeira que a própria chave listar. */
export const COMPARE_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-3.5-flash']
const MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'
const TIMEOUT_MS = 30_000
const PROMPT = 'Responde só: ok'
// a tabela só aceita "AAAA-MM-DD chamada <uuid>"; ids fixos = uma vez por dia cada
const SLOT = { modelo: 'd1a90000-0000-4000-8000-000000000001', comparacao: 'd1a90000-0000-4000-8000-000000000002' }

export type Probe = {
  teste: string; modelo: string | null; inicio: string; latencia_ms: number; http: number | null
  /** só em erro: código, estado e mensagem da Google, sem a chave e sem números de projeto completos */
  erro: { code: unknown; status: unknown; message: string; details: string | null } | null
  tokens: ReturnType<typeof readUsage> | null
}

export type DiagDeps = {
  key: () => string
  now: () => Date
  fetchFn: typeof fetch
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

async function probe(teste: string, modelo: string | null, url: string, init: RequestInit, key: string, d: DiagDeps): Promise<{ p: Probe; raw: string }> {
  const at = d.now()
  let http: number | null = null
  let raw = ''
  let erro: Probe['erro'] = null
  try {
    const res = await d.fetchFn(url, { ...init, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-store' })
    http = res.status
    raw = await res.text()
    if (!res.ok) {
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
    erro = { code: null, status: null, message: (e as Error)?.name === 'TimeoutError' ? `sem resposta em ${TIMEOUT_MS / 1000} s` : 'falha de rede', details: null }
  }
  return { p: { teste, modelo, inicio: at.toISOString(), latencia_ms: d.now().getTime() - at.getTime(), http, erro, tokens: http === 200 && modelo ? readUsage(raw) : null }, raw }
}

export async function diagnose(d: DiagDeps = realDeps) {
  const key = d.key()
  if (!key) return { ok: false as const, error: 'Falta a GEMINI_API_KEY no servidor.' }
  const testes: Probe[] = []
  const notas: string[] = []

  const list = await probe('listar modelos', null, MODELS_URL, { method: 'GET' }, key, d)
  testes.push(list.p)
  let models: string[] = []
  try {
    models = (JSON.parse(list.raw)?.models ?? []).map((m: { name?: string }) => String(m.name).replace(/^models\//, ''))
  } catch {}

  const generate = async (slot: keyof typeof SLOT, teste: string, model: string, config: Record<string, unknown>) => {
    const r = await d.reserve(`${lisbonParts(d.now()).date} chamada ${SLOT[slot]}`)
    if (!r.ok) {
      notas.push(`${teste}: não corrido (${r.motivo})`)
      return null
    }
    const { p, raw } = await probe(teste, model, GEMINI_ENDPOINT, { method: 'POST', body: JSON.stringify({ input: PROMPT, ...config, model, store: false }) }, key, d)
    testes.push(p)
    const code = p.http === 200 ? null : ['diag', p.http ?? 'rede', apiReason(raw)].filter(Boolean).join('_').slice(0, 40)
    await d.finish(r.id, code, { model, latency_ms: p.latencia_ms, ...p.tokens }).catch(() => notas.push('registo da chamada não fechado'))
    return p
  }

  const minimal = { generation_config: { max_output_tokens: 256, thinking_level: 'low' } }
  const main = await generate('modelo', 'pedido mínimo, modelo em uso', GEMINI_MODEL, minimal)
  if (main && (main.http ?? 0) >= 500) {
    const other = COMPARE_MODELS.find((m) => models.includes(m))
    if (other) await generate('comparacao', 'pedido mínimo, outro modelo, mesma chave', other, minimal)
    else notas.push('comparação não corrida: a chave não listou nenhum dos modelos alternativos')
  } else if (main?.http === 200) {
    await generate('comparacao', 'mesmo modelo, configuração das tarefas', GEMINI_MODEL, {
      generation_config: { max_output_tokens: 32_768, thinking_level: 'medium' },
      response_format: { type: 'text', mime_type: 'application/json', schema: { type: 'object', properties: { resposta: { type: 'string' } }, required: ['resposta'] } },
    })
  }
  return {
    ok: true as const,
    chave: `••••${key.slice(-4)}`,
    modelo_em_uso: GEMINI_MODEL,
    modelos_listados: models.length,
    modelo_em_uso_listado: models.includes(GEMINI_MODEL),
    testes,
    notas,
  }
}
