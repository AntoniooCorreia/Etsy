import { unstable_cache } from 'next/cache'
import { db } from './db'
import { etsyFetch, etsyShopId } from './etsy'
import { buildBoard, toOrder, totals, windows, type Board, type MotorProduct, type Order, type Orders, type Receipt } from './kpis'

/** Leitura dos dados do quadro de KPIs. Só lê: nunca escreve no Etsy nem na base de dados do motor. */

const MONTHS = 13

/** Encomendas do Etsy desde o início da janela, no máximo de 15 em 15 minutos (o Office atualiza-se a cada 20 s). */
const etsyOrders = unstable_cache(
  async (from: string): Promise<{ readAt: string; orders: Order[] }> => {
    const shop = await etsyShopId()
    const min = Math.floor(Date.parse(from) / 1000)
    const byId = new Map<number, Order>()
    for (let offset = 0; ; offset += 100) {
      const page = (await etsyFetch(`/application/shops/${shop}/receipts?min_created=${min}&limit=100&offset=${offset}`)) as { count: number; results: Receipt[] }
      for (const r of page.results) {
        const o = toOrder(r)
        if (o) byId.set(o.id, o)
      }
      if (!page.results.length || offset + 100 >= page.count) break
    }
    const orders = [...byId.values()]
    // só totais (nada de clientes): permite comparar produção com o Etsy pelos registos do Vercel
    const w = windows(new Date())
    const [m, d] = [totals(orders, w.thisMonth), totals(orders, w.last30)]
    console.info(`kpis: mês ${m.revenue} € em ${m.orders} (desc. ${m.discount}); 30 dias ${d.revenue} € em ${d.orders} (desc. ${d.discount}); ${orders.filter((o) => o.mismatch).length} por conferir`)
    return { readAt: new Date().toISOString(), orders }
  },
  ['kpis-etsy-orders-v2'],
  { revalidate: 900 },
)

/** Plano B: cópia diária das transações. Preço de tabela (sem descontos), por isso o quadro avisa. */
async function tableOrders(from: string): Promise<{ readAt: string | null; orders: Order[] }> {
  const orders: Order[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db().from('sales').select('transaction_id,listing_id,quantity,amount,sold_at').gte('sold_at', from).order('transaction_id').range(i, i + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) {
      orders.push({ id: Number(r.transaction_id), at: new Date(r.sold_at).toISOString(), revenue: Number(r.amount), items: [{ listing_id: r.listing_id ? Number(r.listing_id) : null, qty: r.quantity }] })
    }
    if ((data ?? []).length < 1000) break
  }
  const { data: st } = await db().from('settings').select('value').eq('key', 'pruner_state').maybeSingle()
  return { readAt: (st?.value as { last_sales_sync?: string } | null)?.last_sales_sync ?? null, orders }
}

export async function getOrders(now = new Date()): Promise<Orders> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (MONTHS - 1), 1)).toISOString()
  try {
    return { source: 'etsy', from, ...(await etsyOrders(from)) }
  } catch (e) {
    console.error('kpis: encomendas do Etsy', e)
    return { source: 'tabela', from, error: (e as Error).message.slice(0, 200), ...(await tableOrders(from)) }
  }
}

/** Só os produtos do motor (shop.listings) já publicados; views e favoritos da cópia diária do Etsy. */
async function motorProducts(): Promise<Omit<MotorProduct, 'sales'>[]> {
  const { data, error } = await db().from('listings').select('id,short_name,title,etsy_listing_id,created_at').eq('status', 'active').not('etsy_listing_id', 'is', null).limit(1000)
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const stats = await inventory(rows.map((r) => Number(r.etsy_listing_id)))
  return rows.map((r) => {
    const s = stats.get(Number(r.etsy_listing_id))
    return {
      id: r.id, name: r.short_name || r.title.split(',')[0], listing_id: Number(r.etsy_listing_id), published: r.created_at,
      views: s?.views ?? null, favorers: s?.favorers ?? null, statsAt: s?.synced_at ?? null,
    }
  })
}

type Inv = { listing_id: number; title: string; views: number | null; favorers: number | null; synced_at: string | null }
async function inventory(ids: number[]) {
  const out = new Map<number, Inv>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db().from('inventory').select('listing_id,title,views,favorers,synced_at').in('listing_id', ids.slice(i, i + 150))
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as Inv[]) out.set(Number(r.listing_id), r)
  }
  return out
}

export async function getBoard(now = new Date()): Promise<Board> {
  const [data, products] = await Promise.all([getOrders(now), motorProducts()])
  const recent = now.getTime() - 62 * 86_400_000
  const ids = new Set(data.orders.filter((o) => Date.parse(o.at) > recent).flatMap((o) => o.items.map((i) => i.listing_id)).filter((x): x is number => !!x))
  const names = new Map([...(await inventory([...ids]))].map(([id, r]) => [id, r.title]))
  for (const p of products) names.set(p.listing_id, p.name)
  return buildBoard({ now, data, names, products, months: MONTHS })
}
