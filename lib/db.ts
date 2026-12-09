import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from './env'
import type { ProductSpec } from './spec'

let client: SupabaseClient<any, 'shop'> | null = null

/** Cliente com service role, preso ao schema "shop". Só para código de servidor. */
export function db() {
  if (!client) {
    client = createClient<any, 'shop'>(env.supabaseUrl(), env.supabaseServiceKey(), {
      db: { schema: 'shop' },
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return client
}

export const FILES_BUCKET = 'shop-files'

export type Niche = {
  id: string
  slug: string
  name: string
  audience: string | null
  rationale: string | null
  evidence: { claim: string; source?: string }[]
  status: 'idea' | 'active' | 'dropped'
  language: string
  product_kind: string
  created_at: string
}

export type Product = {
  id: string
  niche_id: string | null
  slug: string
  title: string
  subtitle: string | null
  description: string
  tags: string[]
  price_cents: number
  currency: string
  language: string
  status: 'review' | 'published' | 'archived' | 'failed'
  spec: ProductSpec
  file_path: string | null
  file_bytes: number | null
  created_at: string
  published_at: string | null
}

export type Run = {
  id: string
  kind: string
  status: 'running' | 'ok' | 'error'
  detail: unknown
  error: string | null
  started_at: string
  finished_at: string | null
}

export async function getSetting<T>(key: string): Promise<T | null> {
  const { data, error } = await db().from('settings').select('value').eq('key', key).maybeSingle()
  if (error) throw error
  return (data?.value as T) ?? null
}

export async function setSetting(key: string, value: unknown) {
  if (value === null || value === undefined) {
    // a coluna "value" não aceita null: apagar a linha é o mesmo que limpar a definição
    const { error } = await db().from('settings').delete().eq('key', key)
    if (error) throw error
    return
  }
  const { error } = await db()
    .from('settings')
    .upsert({ key, value, updated_at: new Date().toISOString() })
  if (error) throw error
}

/** Regista uma execução do motor e devolve uma função para a fechar. */
export async function startRun(kind: string) {
  const { data, error } = await db().from('runs').insert({ kind }).select('id').single()
  if (error) throw error
  const id = data.id as string
  return {
    id,
    ok: async (detail: unknown) => {
      await db()
        .from('runs')
        .update({ status: 'ok', detail, finished_at: new Date().toISOString() })
        .eq('id', id)
    },
    fail: async (err: unknown, detail?: unknown) => {
      await db()
        .from('runs')
        .update({
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
          detail: detail ?? null,
          finished_at: new Date().toISOString(),
        })
        .eq('id', id)
    },
  }
}
