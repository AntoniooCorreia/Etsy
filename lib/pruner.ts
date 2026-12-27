import { db, getSetting, setSetting } from './db'
import { etsyFetch, etsyShopId, etsyStatus } from './etsy'
import { pendingListings } from './prune-guard'
import { DEFAULT_PRUNE, LEVELS, scoreListing, shopBaseline, type Level, type PruneSettings } from './prune-score'

/**
 * Gestor de limpeza da loja.
 *
 * - Lê todos os anúncios ativos (views, favoritos, datas, renovação automática).
 * - Lê as vendas (transações) para saber quanto cada anúncio vendeu.
 * - Guarda uma fotografia diária das views, para calcular as views dos últimos 30 dias.
 * - Pontua cada anúncio (lib/prune-score.ts) e decide: cortar / vigiar / manter / protegido.
 * - Todos os dias, em modo automático, desliga a renovação de TODOS os candidatos. "Cortar" = DESLIGAR A RENOVAÇÃO AUTOMÁTICA. O anúncio fica no ar até ao fim
 *   do período que já pagaste e depois expira sozinho, sem custo. Nada é apagado e tudo se reverte.
 *   Se um anúncio cortado por nós voltar a merecer (ex.: vende), a renovação é religada.
 */

export type InventoryRow = {
  listing_id: number
  title: string
  state: string
  url: string | null
  price: number
  currency: string | null
  views: number
  favorers: number
  created_at: string | null
  ending_at: string | null
  auto_renew: boolean
  sales: number
  sales_365: number
  revenue: number
  last_sale_at: string | null
  views_30d: number | null
  score: number | null
  expected_sales: number | null
  expected_revenue: number | null
  decision: 'cut' | 'watch' | 'keep' | 'protected' | 'new' | null
  reason: string | null
  protected: boolean
  cut_by_us: boolean
  action_at: string | null
  action_error: string | null
  synced_at: string
}

type PrunerState = {
  last_inventory_sync?: string
  last_sales_sync?: string
  last_snapshot_day?: string
  sales_ok?: boolean
  sales_error?: string | null
  last_run?: string
  last_result?: Record<string, unknown>
}

const DAY = 86_400_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const today = () => new Date().toISOString().slice(0, 10)

export async function getPruneSettings(): Promise<PruneSettings> {
  return { ...DEFAULT_PRUNE, ...((await getSetting<Partial<PruneSettings>>('pruner_settings')) ?? {}) }
}
export async function savePruneSettings(patch: Partial<PruneSettings>) {
  const cur = await getPruneSettings()
  await setSetting('pruner_settings', { ...cur, ...patch })
}
export async function getPrunerState(): Promise<PrunerState> {
  return (await getSetting<PrunerState>('pruner_state')) ?? {}
}
async function patchState(patch: Partial<PrunerState>) {
  await setSetting('pruner_state', { ...(await getPrunerState()), ...patch })
}

export async function listInventory(): Promise<InventoryRow[]> {
  const rows: InventoryRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().from('inventory').select('*').order('score', { ascending: true, nullsFirst: false }).range(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as InventoryRow[]))
    if (!data || data.length < 1000) break
  }
  return rows
}

/* ------------------------------------------------------------------ leitura do Etsy */

type EtsyListing = {
  listing_id: number
  title: string
  url?: string
  state: string
  price?: { amount: number; divisor: number; currency_code: string }
  views?: number
  num_favorers?: number
  original_creation_timestamp?: number
  created_timestamp?: number
  ending_timestamp?: number
  should_auto_renew?: boolean
}

const ts = (s?: number) => (s ? new Date(s * 1000).toISOString() : null)

async function syncInventory(shopId: number) {
  const seen: number[] = []
  const rows: Record<string, unknown>[] = []
  for (let offset = 0; ; offset += 100) {
    const page = (await etsyFetch(`/application/shops/${shopId}/listings?state=active&limit=100&offset=${offset}`)) as {
      count: number
      results: EtsyListing[]
    }
    for (const l of page.results) {
      seen.push(l.listing_id)
      rows.push({
        listing_id: l.listing_id,
        title: l.title,
        state: l.state,
        url: l.url ?? null,
        price: l.price ? l.price.amount / l.price.divisor : 0,
        currency: l.price?.currency_code ?? null,
        views: l.views ?? 0,
        favorers: l.num_favorers ?? 0,
        created_at: ts(l.original_creation_timestamp ?? l.created_timestamp),
        ending_at: ts(l.ending_timestamp),
        auto_renew: l.should_auto_renew ?? true,
        synced_at: new Date().toISOString(),
      })
    }
    if (page.results.length < 100 || offset + 100 >= page.count) break
    await sleep(120)
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db().from('inventory').upsert(rows.slice(i, i + 500), { onConflict: 'listing_id' })
    if (error) throw new Error(error.message)
  }
  // o que já não está ativo (expirou, foi vendido, apagado) sai da análise
  if (seen.length) {
    const { data } = await db().from('inventory').select('listing_id').eq('state', 'active')
    const gone = (data ?? []).map((r) => r.listing_id as number).filter((id) => !seen.includes(id))
    for (let i = 0; i < gone.length; i += 200) {
      await db().from('inventory').update({ state: 'gone', decision: null }).in('listing_id', gone.slice(i, i + 200))
    }
  }
  return rows.length
}

/** Lê transações da mais recente para a mais antiga e pára quando encontra uma que já tem. */
async function syncSales(shopId: number, full: boolean) {
  let added = 0
  for (let offset = 0; offset < 50_000; offset += 100) {
    const page = (await etsyFetch(`/application/shops/${shopId}/transactions?limit=100&offset=${offset}`)) as {
      count: number
      results: { transaction_id: number; listing_id: number | null; quantity: number; price?: { amount: number; divisor: number }; created_timestamp?: number; create_timestamp?: number }[]
    }
    if (!page.results.length) break
    const ids = page.results.map((t) => t.transaction_id)
    const { data: known } = await db().from('sales').select('transaction_id').in('transaction_id', ids)
    const knownSet = new Set((known ?? []).map((k) => Number(k.transaction_id)))
    const fresh = page.results.filter((t) => !knownSet.has(t.transaction_id))
    if (fresh.length) {
      const { error } = await db().from('sales').upsert(
        fresh.map((t) => ({
          transaction_id: t.transaction_id,
          listing_id: t.listing_id,
          quantity: t.quantity ?? 1,
          amount: t.price ? (t.price.amount / t.price.divisor) * (t.quantity ?? 1) : 0,
          sold_at: new Date((t.created_timestamp ?? t.create_timestamp ?? 0) * 1000).toISOString(),
        })),
        { onConflict: 'transaction_id' },
      )
      if (error) throw new Error(error.message)
      added += fresh.length
    }
    if (!full && fresh.length < page.results.length) break // chegámos ao que já tínhamos
    if (offset + 100 >= page.count) break
    await sleep(120)
  }
  return added
}

/** Junta vendas por anúncio e as views dos últimos 30 dias (a partir das fotografias diárias). */
async function enrich() {
  const all: { listing_id: number; quantity: number; amount: number; sold_at: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().from('sales').select('listing_id,quantity,amount,sold_at').range(from, from + 999)
    if (error) throw new Error(error.message)
    all.push(...((data ?? []) as typeof all))
    if (!data || data.length < 1000) break
  }
  const yearAgo = Date.now() - 365 * DAY
  const agg = new Map<number, { sales: number; sales_365: number; revenue: number; last: string | null }>()
  for (const s of all) {
    if (!s.listing_id) continue
    const a = agg.get(s.listing_id) ?? { sales: 0, sales_365: 0, revenue: 0, last: null }
    a.sales += s.quantity
    a.revenue += Number(s.amount)
    if (new Date(s.sold_at).getTime() >= yearAgo) a.sales_365 += s.quantity
    if (!a.last || s.sold_at > a.last) a.last = s.sold_at
    agg.set(s.listing_id, a)
  }

  // fotografia mais antiga entre 28 e 40 dias atrás → views nos últimos ~30 dias
  const d40 = new Date(Date.now() - 40 * DAY).toISOString().slice(0, 10)
  const d28 = new Date(Date.now() - 28 * DAY).toISOString().slice(0, 10)
  const old = new Map<number, { day: string; views: number }>()
  for (let from = 0; ; from += 1000) {
    const { data } = await db().from('inventory_views').select('listing_id,day,views').gte('day', d40).lte('day', d28).range(from, from + 999)
    for (const r of data ?? []) {
      const cur = old.get(r.listing_id)
      if (!cur || r.day < cur.day) old.set(r.listing_id, { day: r.day, views: r.views })
    }
    if (!data || data.length < 1000) break
  }
  return { agg, old }
}

async function snapshotViews(rows: InventoryRow[]) {
  const day = today()
  const snap = rows.filter((r) => r.state === 'active').map((r) => ({ listing_id: r.listing_id, day, views: r.views, favorers: r.favorers }))
  for (let i = 0; i < snap.length; i += 500) {
    await db().from('inventory_views').upsert(snap.slice(i, i + 500), { onConflict: 'listing_id,day' })
  }
}

/* ------------------------------------------------------------------ análise */

export async function analyze(settings?: PruneSettings) {
  const s = settings ?? (await getPruneSettings())
  const rows = (await listInventory()).filter((r) => r.state === 'active')
  const { agg, old } = await enrich()
  const now = Date.now()
  for (const r of rows) {
    const a = agg.get(r.listing_id)
    r.sales = a?.sales ?? 0
    r.sales_365 = a?.sales_365 ?? 0
    r.revenue = Number((a?.revenue ?? 0).toFixed(2))
    r.last_sale_at = a?.last ?? null
    const o = old.get(r.listing_id)
    r.views_30d = o ? Math.max(0, Math.round(((r.views - o.views) * 30) / Math.max(1, (now - new Date(o.day).getTime()) / DAY))) : null
  }
  const base = shopBaseline(rows.filter((r) => r.created_at && now - new Date(r.created_at).getTime() > 30 * DAY))
  const updates = rows.map((r) => {
    const res = scoreListing(r, base, s, now)
    Object.assign(r, res)
    return {
      listing_id: r.listing_id,
      sales: r.sales,
      sales_365: r.sales_365,
      revenue: r.revenue,
      last_sale_at: r.last_sale_at,
      views_30d: r.views_30d,
      ...res,
    }
  })
  for (let i = 0; i < updates.length; i += 500) {
    const chunk = updates.slice(i, i + 500)
    // atualização em lote (função SQL), para não fazer 1000 pedidos
    const { error } = await db().rpc('inventory_apply_scores', { payload: chunk })
    if (error) throw new Error(error.message)
  }
  return { rows, base }
}

/** Quantos anúncios cada nível cortaria (para comparar no painel). */
export function simulateLevels(rows: InventoryRow[], s: PruneSettings, cr: number) {
  const out: Record<Level, number> = { interesse: 0, economico: 0, equilibrado: 0, agressivo: 0 }
  for (const level of Object.keys(LEVELS) as Level[]) {
    out[level] = rows.filter((r) => r.state === 'active' && scoreListing(r, { cr }, { ...s, level }).decision === 'cut').length
  }
  return out
}

/* ------------------------------------------------------------------ ações no Etsy */

async function setAutoRenew(shopId: number, listingId: number, on: boolean) {
  await etsyFetch(`/application/shops/${shopId}/listings/${listingId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ should_auto_renew: on ? 'true' : 'false' }),
  })
}

async function changesToday() {
  const start = new Date()
  start.setUTCHours(0, 0, 0, 0)
  const { count } = await db().from('pruner_log').select('id', { count: 'exact', head: true }).in('action', ['renew_off', 'renew_on']).gte('at', start.toISOString())
  return count ?? 0
}

async function log(listing_id: number | null, action: string, detail: string) {
  await db().from('pruner_log').insert({ listing_id, action, detail })
}

/**
 * Ação manual no painel.
 * - religar: também protege o anúncio, para o automático não o voltar a cortar.
 * - desligar: recusado se houver encomenda pendente; fica como decisão tua (cut_by_us = false), o automático nunca a desfaz.
 */
export async function toggleListing(listingId: number, on: boolean) {
  const shopId = await etsyShopId()
  if (!on && (await pendingListings(etsyFetch, shopId)).has(listingId)) {
    throw new Error('Este anúncio tem uma encomenda pendente: não foi cortado.')
  }
  await setAutoRenew(shopId, listingId, on)
  await db()
    .from('inventory')
    .update({ auto_renew: on, cut_by_us: false, ...(on ? { protected: true } : {}), action_at: new Date().toISOString(), action_error: null })
    .eq('listing_id', listingId)
  await log(listingId, on ? 'renew_on' : 'renew_off', 'manual')
}

async function applyActions(rows: InventoryRow[], s: PruneSettings, unlimited = false) {
  const shopId = await etsyShopId()
  let budget = unlimited ? Number.MAX_SAFE_INTEGER : Math.max(0, s.dailyCap - (await changesToday()))
  const res = { renewOff: 0, renewOn: 0, errors: 0, capped: false, held: 0, guardError: null as string | null }
  // 1. religar o que cortámos e voltou a valer (vendeu, ganhou favoritos, foi protegido)
  const revive = rows.filter((r) => r.cut_by_us && !r.auto_renew && r.decision && r.decision !== 'cut')
  // 2. cortar: os piores primeiro, e só os que acabam primeiro dentro do período
  let cut = rows
    .filter((r) => r.decision === 'cut' && r.auto_renew)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
  // 3. guarda: nunca cortar um anúncio com encomenda pendente; se não der para saber, não corta nenhum
  if (cut.length) {
    try {
      const pending = await pendingListings(etsyFetch, shopId)
      const free = cut.filter((r) => !pending.has(r.listing_id))
      res.held = cut.length - free.length
      cut = free
    } catch (e) {
      res.guardError = (e as Error).message.slice(0, 300)
      cut = []
    }
  }
  const one = async (r: InventoryRow, on: boolean) => {
    try {
      await setAutoRenew(shopId, r.listing_id, on)
      await db().from('inventory').update({ auto_renew: on, cut_by_us: !on, action_at: new Date().toISOString(), action_error: null }).eq('listing_id', r.listing_id)
      await log(r.listing_id, on ? 'renew_on' : 'renew_off', `auto · pontuação ${r.score} · ${r.reason}`)
      if (on) res.renewOn++
      else res.renewOff++
    } catch (e) {
      res.errors++
      await db().from('inventory').update({ action_error: (e as Error).message.slice(0, 300) }).eq('listing_id', r.listing_id)
    }
  }
  // lotes de 5 em paralelo, ~1 lote por 0,6 s → ~8 pedidos/s (o Etsy deixa 10/s)
  const started = Date.now()
  for (const [list, on] of [[revive, true], [cut, false]] as const) {
    for (let i = 0; i < list.length; i += 5) {
      if (budget <= 0 || Date.now() - started > 240_000) {
        res.capped = true // o resto fica para a próxima passagem (cron ou novo clique)
        break
      }
      const batch = list.slice(i, i + Math.min(5, budget))
      const t0 = Date.now()
      await Promise.all(batch.map((r) => one(r, on)))
      budget -= batch.length
      await sleep(Math.max(0, 600 - (Date.now() - t0)))
    }
  }
  return res
}

/* ------------------------------------------------------------------ ciclo */

/**
 * Corre no cron diário; a leitura do Etsy e a análise uma vez por dia (a partir das 06:00), salvo `force`.
 * Com o modo 'off' só lê (anúncios, vendas, views); cortes só no modo 'auto' ou com o botão "Cortar todos".
 * Só age no Etsy se as vendas foram lidas com sucesso: sem vendas, não há decisão segura.
 */
export async function runPruner({ force = false, cutAll = false } = {}) {
  const status = await etsyStatus()
  if (!status.connected) return { skipped: 'Etsy não ligado' }
  const s = await getPruneSettings()
  // Desligado = nunca mexe em anúncios, mas continua a ler o Etsy (anúncios, views, vendas) uma vez por dia,
  // para o painel mostrar o estado real do próprio dia (auditoria do Muse, 21/12/2026).
  const st = await getPrunerState()
  // uma vez por dia, na primeira passagem do cron a partir das 06:00 (hora de Lisboa ≈ UTC)
  const lastDay = st.last_inventory_sync?.slice(0, 10)
  const due = !lastDay || (lastDay < today() && new Date().getUTCHours() >= 6)
  if (!force && !cutAll && !due) return { skipped: 'Ainda não é hora' }

  const shopId = await etsyShopId()
  const fresh = cutAll && st.sales_ok && st.last_inventory_sync && Date.now() - new Date(st.last_inventory_sync).getTime() < 15 * 60_000
  let listings = 0
  if (!fresh) {
    listings = await syncInventory(shopId)
    await patchState({ last_inventory_sync: new Date().toISOString() })
  }

  let salesOk = !!fresh
  let salesError: string | null = null
  if (!fresh) {
    try {
      await syncSales(shopId, !st.sales_ok)
      salesOk = true
    } catch (e) {
      salesError = (e as Error).message
    }
  }
  await patchState({ sales_ok: salesOk, sales_error: salesError, last_sales_sync: salesOk ? new Date().toISOString() : st.last_sales_sync })

  const { rows } = await analyze(s)
  if (st.last_snapshot_day !== today()) {
    await snapshotViews(rows)
    await patchState({ last_snapshot_day: today() })
  }

  let actions: Awaited<ReturnType<typeof applyActions>> | { skipped: string } = { skipped: s.mode === 'off' ? 'desligado: só leitura' : 'modo relatório' }
  if (s.mode === 'auto' || cutAll) {
    // sem vendas não há decisão segura: nunca age às cegas
    actions = salesOk ? await applyActions(rows, s, cutAll) : { skipped: 'sem acesso às vendas: liga o Etsy outra vez' }
  }
  const result = {
    listings,
    cut: rows.filter((r) => r.decision === 'cut').length,
    watch: rows.filter((r) => r.decision === 'watch').length,
    actions,
  }
  await patchState({ last_run: new Date().toISOString(), last_result: result })
  return result
}

/** Só lê as vendas e recalcula as decisões. Nunca mexe em anúncios no Etsy. */
export async function checkSales() {
  const st = await getPrunerState()
  const shopId = await etsyShopId()
  try {
    const added = await syncSales(shopId, !st.sales_ok)
    await patchState({ sales_ok: true, sales_error: null, last_sales_sync: new Date().toISOString() })
    const { rows } = await analyze()
    return { sales_ok: true, added, cut: rows.filter((r) => r.decision === 'cut').length }
  } catch (e) {
    await patchState({ sales_ok: false, sales_error: (e as Error).message })
    return { sales_ok: false, error: (e as Error).message }
  }
}
