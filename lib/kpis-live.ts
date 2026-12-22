import { createHash } from 'node:crypto'
import { db } from './db'
import { etsyFetch, etsyQuota, etsyShopId } from './etsy'
import { buildBoard, totals, windows, type Metric, type MotorProduct, type Order, type Orders } from './kpis'
import { SHARE_MS, SOURCES, SOURCE_KEYS, sortWinners, type Live, type Quota, type SourceKey, type Traffic, type Winner } from './kpis-live-shared'
import { reconcile, type Reconciliation } from './reconciliation'
import { isDue, ordersFrom, tick, type Deps, type Row, type Stats, type Values } from './kpis-worker'

/**
 * KPIs ao vivo no servidor: junta a última leitura do Etsy (shop.kpi_cache) com os nomes e as cópias diárias da BD.
 * Só lê o Etsy; não publica, não corta, não envia mensagens e não chama modelos de IA (scripts/test-kpis-vivo.ts confirma-o).
 */

const MONTHS = 13
const DAY = 86_400_000
const must = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as NonNullable<T>
}

/* ---------- leituras da BD, partilhadas dentro do mesmo servidor ---------- */

const META = 'key,changed_at,read_at,tried_at,next_at,failures,error'
const readMeta = async () => must(await db().from('kpi_cache').select(META)) as Row[]
const readQuota = async () => {
  const { data } = await db().from('kpi_cache').select('value').eq('key', 'lock').maybeSingle()
  return (data?.value as Quota | null) ?? null
}

// os valores são grandes e mudam pouco: só se voltam a ler quando changed_at muda
const values = new Map<SourceKey, { at: string | null; value: unknown }>()
async function readValue<K extends SourceKey>(key: K, changedAt: string | null): Promise<Values[K] | null> {
  if (!changedAt) return null
  const hit = values.get(key)
  if (hit?.at === changedAt) return hit.value as Values[K]
  const { data, error } = await db().from('kpi_cache').select('value,changed_at').eq('key', key).single()
  if (error) throw new Error(error.message)
  values.set(key, { at: data.changed_at, value: data.value })
  return data.value as Values[K]
}

const INV = 'listing_id,title,state,views,favorers,sales,synced_at,winner_at,winner_by,winner_note'
type Inv = {
  listing_id: number; title: string; state: string; views: number | null; favorers: number | null; sales: number | null; synced_at: string | null
  winner_at: string | null; winner_by: Winner['by'] | null; winner_note: string | null
}
const winnerRows = async () => must(await db().from('inventory').select(INV).not('winner_at', 'is', null).limit(200)) as unknown as Inv[]

async function inventory(ids: number[]): Promise<Inv[]> {
  const out: Inv[] = []
  for (let i = 0; i < ids.length; i += 150) out.push(...(must(await db().from('inventory').select(INV).in('listing_id', ids.slice(i, i + 150))) as unknown as Inv[]))
  return out
}

type Motor = { id: string; short_name: string | null; title: string; etsy_listing_id: number; created_at: string }
const motorRows = async () => must(await db().from('listings').select('id,short_name,title,etsy_listing_id,created_at').eq('status', 'active').not('etsy_listing_id', 'is', null).limit(1000)) as Motor[]

/** Guarda o resultado durante `ms`; pedidos ao mesmo tempo esperam pela mesma leitura. */
function shared<A extends unknown[], T>(ms: number, load: (...a: A) => Promise<T>) {
  let hit: { at: number; key: string; p: Promise<T> } | null = null
  return (key: string, ...a: A) => {
    if (hit && hit.key === key && Date.now() - hit.at < ms) return hit.p
    const p = load(...a)
    const mine = { at: Date.now(), key, p }
    hit = mine
    p.catch(() => { if (hit === mine) hit = null })
    return p
  }
}
/** Nomes e cópia diária dos anúncios com vendas recentes e dos produtos do motor: mudam poucas vezes por dia. */
const catalog = shared(60_000, async (soldIds: number[]) => {
  const motor = await motorRows()
  const inv = await inventory([...new Set([...soldIds, ...motor.map((m) => Number(m.etsy_listing_id))])])
  return { motor, inv: new Map(inv.map((r) => [Number(r.listing_id), r])) }
})

/* ---------- ligação do leitor ao Etsy e à BD ---------- */

async function weekBase(): Promise<Values['listings']['base']> {
  const limit = new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10)
  const { data, error } = await db().from('inventory_views').select('day').lte('day', limit).order('day', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const per: Stats = {}
  for (let i = 0; ; i += 1000) {
    const rows = must(await db().from('inventory_views').select('listing_id,views,favorers').eq('day', data.day).order('listing_id').range(i, i + 999))
    for (const r of rows) per[r.listing_id] = [r.views, r.favorers]
    if (rows.length < 1000) return { day: data.day as string, per }
  }
}

const deps: Deps = {
  now: () => Date.now(),
  meta: readMeta,
  value: readValue,
  // uma só instrução: o Postgres deixa passar um e os outros já encontram next_at no futuro
  claim: async (stamp, now, until) => must(await db().from('kpi_cache').update({ tried_at: stamp, next_at: until }).eq('key', 'lock').lte('next_at', now).select('key')).length === 1,
  release: async (stamp, next, quota) => { must(await db().from('kpi_cache').update({ next_at: next, ...(quota ? { value: quota } : {}) }).eq('key', 'lock').eq('tried_at', stamp)) },
  save: async (key, patch) => { must(await db().from('kpi_cache').update(patch).eq('key', key)) },
  get: (path) => etsyFetch(path),
  shopId: etsyShopId,
  quota: etsyQuota,
  trackedIds: async () => [...new Set([...(await winnerRows()).map((r) => Number(r.listing_id)), ...(await motorRows()).map((r) => Number(r.etsy_listing_id))])],
  weekBase,
}

const accountLog = (r: Reconciliation | null, error: string | null) =>
  r ? `reconciliação desde ${r.from.slice(0, 10)}: abertura ${r.opening}; ${r.lines.map((l) => `${l.key} ${l.cents}`).join('; ')}; final ${r.closing}; créditos ${r.credits}; débitos ${r.debits}; diferença ${r.gap} (cêntimos, ${r.moves} movimentos, ${r.orders} encomendas)` : `sem reconciliação: ${error ?? 'falta uma leitura'}`

/** Põe o Etsy em dia. Chama-se depois de responder (after), para ninguém esperar pelo Etsy. */
export async function refreshLive(only?: readonly SourceKey[]) {
  const done = await tick(deps, only)
  if (!done?.length) return done
  const q = etsyQuota()
  // só totais, nada de clientes: permite confirmar em produção pelos registos do Vercel
  const meta = await readMeta()
  const at = (k: SourceKey) => meta.find((r) => r.key === k)
  const o = done.includes('orders') || done.includes('ledger') ? await readValue('orders', at('orders')?.changed_at ?? null) : null
  const b = done.includes('ledger') ? await readValue('ledger', at('ledger')?.changed_at ?? null) : null
  const a = b && account(b, o, at('ledger')?.read_at)
  const w = windows(new Date())
  const [m, d] = o ? [totals(o.orders, w.thisMonth), totals(o.orders, w.last30)] : []
  console.info(`kpis ao vivo: lido ${done.join(', ')}${m && d ? `; mês ${m.revenue} € em ${m.orders}; 30 dias ${d.revenue} € em ${d.orders}` : ''}${b ? `; saldo total Etsy Payments ${(b.cents / 100).toFixed(2)} ${b.currency}, último movimento ${b.entryAt}` : ''}${a ? `; ${accountLog(a.reconciliation, a.reconciliationError)}` : ''}; quota Etsy ${q ? `${q.remaining} de ${q.limit}` : 'desconhecida'}`)
  return done
}

/* ---------- encomendas (também usadas na Visão geral) ---------- */

/** Plano B: cópia diária das transações. Preço de tabela (sem descontos), por isso o quadro avisa. */
async function tableOrders(from: string): Promise<{ readAt: string | null; orders: Order[] }> {
  const orders: Order[] = []
  for (let i = 0; ; i += 1000) {
    const rows = must(await db().from('sales').select('transaction_id,listing_id,quantity,amount,sold_at').gte('sold_at', from).order('transaction_id').range(i, i + 999))
    for (const r of rows) orders.push({ id: Number(r.transaction_id), at: new Date(r.sold_at).toISOString(), revenue: Number(r.amount), items: [{ listing_id: r.listing_id ? Number(r.listing_id) : null, qty: r.quantity }] })
    if (rows.length < 1000) break
  }
  return { readAt: await salesCopyAt(), orders }
}
const salesCopyAt = async () => {
  const { data } = await db().from('settings').select('value').eq('key', 'pruner_state').maybeSingle()
  return (data?.value as { last_sales_sync?: string } | null)?.last_sales_sync ?? null
}
const tableCopy = shared(60_000, tableOrders)
const copyDate = shared(60_000, salesCopyAt)

async function storedOrders(rows: Row[], now: number): Promise<Orders> {
  const row = rows.find((r) => r.key === 'orders')
  const from = ordersFrom(now)
  const v = row ? await readValue('orders', row.changed_at) : null
  // uma leitura do Etsy com mais de um dia já vale menos do que a cópia diária
  if (v && row?.read_at && now - Date.parse(row.read_at) < DAY) return { source: 'etsy', from, readAt: row.read_at, orders: v.orders }
  return { source: 'tabela', from, error: row?.error ?? 'primeira leitura a decorrer', ...(await tableCopy(from, from)) }
}

/** Encomendas para páginas que não se atualizam sozinhas: se a leitura tiver mais de 15 min, lê o Etsy antes. */
export async function getOrders(now = new Date()): Promise<Orders> {
  let rows = await readMeta()
  const row = rows.find((r) => r.key === 'orders')
  if (isDue(rows, now.getTime()) && (!row?.read_at || now.getTime() - Date.parse(row.read_at) > 900_000)) {
    await refreshLive(['orders'])
    rows = await readMeta()
  }
  return storedOrders(rows, now.getTime())
}

/* ---------- o quadro ---------- */

export function weekTraffic(v: Values['listings']): Traffic {
  const t: Traffic = { views: 0, favorers: 0, active: 0, week: v.base && { since: v.base.day, views: 0, favorers: 0 } }
  for (const [id, [views, favs]] of Object.entries(v.per)) {
    t.active++
    t.views += views ?? 0
    t.favorers += favs
    const old = v.base?.per[id]
    // sem fotografia nesse dia o anúncio é mais novo ou voltou a ficar ativo: não se sabe o que ganhou, não entra na diferença
    if (t.week && old) {
      t.week.views += Math.max(0, (views ?? 0) - (old[0] ?? 0))
      t.week.favorers += favs - old[1]
    }
  }
  return t
}

/** Vendas de um anúncio nas encomendas do Etsy dentro de uma janela. */
function soldIn(orders: Order[], id: number, from: string) {
  const hits = orders.filter((o) => o.at >= from && o.items.some((i) => i.listing_id === id))
  return { orders: hits.length, items: hits.reduce((s, o) => s + o.items.filter((i) => i.listing_id === id).reduce((n, i) => n + i.qty, 0), 0) }
}

/** Da receita ao saldo. Só com encomendas do Etsy: a cópia diária tem preços de tabela e não serve para contas ao cêntimo. */
export function account(ledger: Values['ledger'] | null, orders: Values['orders'] | null, readAt: string | null | undefined): Pick<Live, 'reconciliation' | 'reconciliationError'> {
  // valores guardados por uma versão anterior: espera pela próxima leitura
  if (!ledger?.book || !orders?.v || !readAt) return { reconciliation: null, reconciliationError: null }
  try {
    return { reconciliation: reconcile(ledger.book, orders.orders, new Date(readAt).toISOString()), reconciliationError: null }
  } catch (e) {
    return { reconciliation: null, reconciliationError: (e as Error).message }
  }
}

type Reading = { views: number | null; favorers: number | null; at: string | null; active: boolean }

export function assemble(input: {
  now: Date; rows: Row[]; data: Orders; shop: Values['shop'] | null; tracked: Values['tracked'] | null; listings: Values['listings'] | null; ledger: Values['ledger'] | null; stored: Values['orders'] | null
  motor: Motor[]; inv: Map<number, Inv>; winners: Inv[]; copyAt: string | null; quota: Quota | null
}): Live {
  const { now, rows, data, listings, inv, ledger } = input
  const row = (k: SourceKey) => rows.find((r) => r.key === k)
  /** A leitura mais recente que houver deste anúncio: de 2 em 2 min, da loja toda ou a cópia diária. */
  const reading = (id: number, daily: Inv | undefined): Reading | null => {
    const options: Reading[] = []
    const add = (s: Stats[string] | undefined, at: string | null | undefined) => { if (s && at) options.push({ views: s[0], favorers: s[1], at, active: s[0] !== null }) }
    add(input.tracked?.per[id], row('tracked')?.read_at)
    add(listings?.per[id], row('listings')?.read_at)
    if (daily) options.push({ views: daily.views, favorers: daily.favorers, at: daily.synced_at, active: daily.state === 'active' })
    return options.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0] ?? null
  }

  const products: Omit<MotorProduct, 'sales'>[] = input.motor.map((m) => {
    const id = Number(m.etsy_listing_id)
    const r = reading(id, inv.get(id))
    return { id: m.id, name: m.short_name || m.title.split(',')[0], listing_id: id, published: m.created_at, views: r?.views ?? null, favorers: r?.favorers ?? null, statsAt: r?.at ?? null }
  })
  const names = new Map([...inv].map(([id, r]) => [id, r.title]))
  for (const w of input.winners) names.set(Number(w.listing_id), w.title)
  for (const p of products) names.set(p.listing_id, p.name)
  const board = buildBoard({ now, data, names, products, months: MONTHS })

  const etsy = data.source === 'etsy'
  const w = windows(now)
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString()
  const day: Metric | null = etsy ? totals(data.orders, { from: midnight, to: w.last30.to, label: '' }) : null

  const winners = sortWinners(input.winners.map((r): Winner => {
    const id = Number(r.listing_id)
    const s = reading(id, r)
    const old = listings?.base?.per[id]
    const month = etsy ? soldIn(data.orders, id, w.last30.from) : null
    // o que se vendeu depois da cópia diária ainda não está nela
    const later = etsy && input.copyAt ? soldIn(data.orders, id, new Date(input.copyAt).toISOString()).items : 0
    return {
      listing_id: id, name: names.get(id) ?? `Anúncio ${id}`, active: s?.active ?? false,
      views: s?.views ?? null, favorers: s?.favorers ?? null,
      views7: old && old[0] !== null && s?.views != null ? Math.max(0, s.views - old[0]) : null,
      sales30: month?.items ?? null, orders30: month?.orders ?? null,
      salesAll: r.sales === null ? null : r.sales + later,
      statsAt: s?.at ?? null, by: r.winner_by!, markedAt: r.winner_at!, note: r.winner_note,
    }
  }))

  const numbers = {
    board,
    today: day && { orders: day.orders, items: day.items, revenue: day.revenue, discount: day.discount, label: midnight.slice(0, 10) },
    shop: input.shop, traffic: listings && weekTraffic(listings), balance: ledger && { cents: ledger.cents, currency: ledger.currency, entryAt: ledger.entryAt }, ...account(ledger, input.stored, row('ledger')?.read_at), winners, salesCopyAt: input.copyAt,
  }
  // a versão ignora as horas das leituras e o fim das janelas ("agora"), que mudam sempre
  const stable = JSON.stringify(numbers, (k, v) => (k === 'to' || k === 'readAt' || k === 'statsAt' ? undefined : v))
  return {
    v: createHash('sha1').update(stable).digest('hex').slice(0, 16),
    now: now.toISOString(),
    ...numbers,
    sources: SOURCE_KEYS.map((key) => {
      const r = row(key)
      return { key, readAt: r?.read_at ?? null, nextAt: r?.next_at ?? now.toISOString(), error: r?.error ?? null, every: SOURCES[key].every }
    }),
    quota: input.quota,
  }
}

const load = shared(SHARE_MS, async (): Promise<{ live: Live; due: boolean }> => {
  const now = new Date()
  const [rows, winners, copyAt, quota] = await Promise.all([readMeta(), winnerRows(), copyDate(''), readQuota()])
  if (!rows.length) throw new Error('falta a tabela dos KPIs ao vivo')
  const at = (k: SourceKey) => rows.find((r) => r.key === k)?.changed_at ?? null
  const [data, shop, tracked, listings, ledger, stored] = await Promise.all([storedOrders(rows, now.getTime()), readValue('shop', at('shop')), readValue('tracked', at('tracked')), readValue('listings', at('listings')), readValue('ledger', at('ledger')), readValue('orders', at('orders'))])
  const recent = new Date(now.getTime() - 62 * DAY).toISOString()
  const sold = [...new Set(data.orders.filter((o) => o.at > recent).flatMap((o) => o.items.map((i) => i.listing_id)).filter((x): x is number => !!x))].sort((a, b) => a - b)
  const { motor, inv } = await catalog(sold.join(), sold)
  return { live: assemble({ now, rows, data, shop, tracked, listings, ledger, stored, motor, inv, winners, copyAt, quota }), due: isDue(rows, now.getTime()) }
})

/** O quadro completo. `due` diz se há alguma fonte à espera de leitura. Pedidos a menos de 4 s partilham o resultado. */
export const getLive = (fresh = false) => load(fresh ? String(Date.now()) : '')
