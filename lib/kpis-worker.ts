import { isDeepStrictEqual } from 'node:util'
import { toOrder, type Order, type Receipt } from './kpis'
import { chained, mergeMoves, monthStart, summarize, type Ledger, type Move } from './reconciliation'
import { SOURCE_KEYS, backoff, nextDelay, type Balance, type Quota, type SourceKey } from './kpis-live-shared'

/**
 * Leitor do Etsy para os KPIs ao vivo. Um só de cada vez em todos os servidores (linha "lock" de shop.kpi_cache),
 * só leituras (GET) e sem IA. As ligações entram por parâmetro para se testar sem rede.
 */

export type Row = {
  key: SourceKey | 'lock'
  changed_at: string | null
  read_at: string | null
  tried_at: string | null
  next_at: string
  failures: number
  error: string | null
}
/** Views e favoritos por anúncio. Views a null: o anúncio não está ativo e o Etsy só as conta nos ativos. */
export type Stats = Record<string, [views: number | null, favorers: number]>
export type Values = {
  /** v 2: cada encomenda traz também impostos e portes */
  orders: { v?: number; from: string; fullAt: string; orders: Order[] }
  shop: { favorers: number; sold: number; active: number }
  tracked: { per: Stats }
  /** opcionais só nos valores guardados por versões antigas, que se leem outra vez por inteiro */
  ledger: Balance & { book?: Ledger; moves?: Move[] }
  listings: { per: Stats; base: { day: string; per: Stats } | null }
}
export type Deps = {
  now: () => number
  meta: () => Promise<Row[]>
  value: <K extends SourceKey>(key: K, changedAt: string | null) => Promise<Values[K] | null>
  /** true só para um dos que pedirem ao mesmo tempo */
  claim: (stamp: string, now: string, until: string) => Promise<boolean>
  release: (stamp: string, next: string, quota: Quota | null) => Promise<void>
  save: (key: SourceKey, patch: Partial<Row> & { value?: unknown }) => Promise<void>
  /** GET ao Etsy */
  get: (path: string) => Promise<unknown>
  shopId: () => Promise<number>
  quota: () => Quota | null
  /** anúncios seguidos de perto: vencedores e produtos do motor */
  trackedIds: () => Promise<number[]>
  /** fotografia diária das views com pelo menos 7 dias */
  weekBase: () => Promise<Values['listings']['base']>
}

const MONTHS = 13
const FULL_EVERY = 6 * 3600_000
const ORDERS_V = 2
const LEASE = 90_000
/** 30 dias, em segundos */
const LEDGER_WINDOW = 30 * 86_400
const iso = (ms: number) => new Date(ms).toISOString()
/** Início da janela de encomendas: 13 meses, contando o atual. */
export const ordersFrom = (now: number) => { const d = new Date(now); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (MONTHS - 1), 1)) }

type Listing = { listing_id: number; state: string; views?: number; num_favorers?: number }
type Entry = { sequence_number: number; ledger_id: number; amount: number; balance: number; currency: string; created_timestamp: number; ledger_type?: string }
const stat = (l: Listing): Stats[string] => [l.state === 'active' ? (l.views ?? null) : null, l.num_favorers ?? 0]

/** Todas as páginas de uma lista, uma a seguir à outra (nunca em paralelo: fica longe do limite por segundo). */
async function pages<T>(d: Deps, path: string, each: (r: T) => void) {
  let seen = 0
  for (let offset = 0; ; offset += 100) {
    const p = (await d.get(`${path}&limit=100&offset=${offset}`)) as { count: number; results: T[] }
    p.results.forEach(each)
    seen += p.results.length
    if (!p.results.length || offset + 100 >= p.count) return { seen, count: p.count }
  }
}

const READ: { [K in SourceKey]: (d: Deps, row: Row) => Promise<Values[K]> } = {
  async orders(d, row) {
    const now = d.now()
    const from = ordersFrom(now)
    const prev = await d.value('orders', row.changed_at)
    const path = `/application/shops/${await d.shopId()}/receipts?`
    const full = !prev || prev.v !== ORDERS_V || !row.read_at || prev.from !== from || now - Date.parse(prev.fullAt) > FULL_EVERY
    const byId = new Map<number, Order>(full ? [] : prev.orders.map((o) => [o.id, o]))
    // 10 min de sobreposição: uma encomenda alterada durante a leitura anterior não se perde
    const filter = full ? `min_created=${Date.parse(from) / 1000}` : `min_last_modified=${Math.floor(Date.parse(row.read_at!) / 1000) - 600}`
    await pages<Receipt>(d, path + filter, (r) => {
      const o = toOrder(r)
      // cancelada ou reembolsada por inteiro depois de contada: sai
      if (o && o.at >= from) byId.set(o.id, o)
      else byId.delete(r.receipt_id)
    })
    if (!byId.size && prev?.orders.length) throw new Error('O Etsy devolveu zero encomendas: fica a leitura anterior')
    return { v: ORDERS_V, from, fullAt: full ? iso(now) : prev.fullAt, orders: [...byId.values()].sort((a, b) => a.id - b.id) }
  },
  async shop(d) {
    const s = (await d.get(`/application/shops/${await d.shopId()}`)) as { num_favorers: number; transaction_sold_count: number; listing_active_count: number }
    if (![s.num_favorers, s.transaction_sold_count, s.listing_active_count].every(Number.isFinite)) throw new Error('Resposta da loja sem totais')
    return { favorers: s.num_favorers, sold: s.transaction_sold_count, active: s.listing_active_count }
  },
  async tracked(d) {
    const ids = await d.trackedIds()
    const per: Stats = {}
    for (let i = 0; i < ids.length; i += 100) {
      const p = (await d.get(`/application/listings/batch?listing_ids=${ids.slice(i, i + 100).join(',')}`)) as { results: Listing[] }
      for (const l of p.results) per[l.listing_id] = stat(l)
    }
    return { per }
  },
  async ledger(d, row) {
    const prev = await d.value('ledger', row.changed_at)
    const path = `/application/shops/${await d.shopId()}/payment-account/ledger-entries?`
    const now = Math.floor(d.now() / 1000)
    const month = monthStart(d.now())
    let currency = ''
    const read = async (from: number, to: number): Promise<Move[]> => {
      const got: Entry[] = []
      await pages<Entry>(d, `${path}min_created=${from}&max_created=${to}`, (e) => { got.push(e) })
      if (new Set(got.map((e) => e.ledger_id)).size > 1) throw new Error('Há mais de um livro de movimentos: não sei qual é o saldo')
      if (new Set(got.map((e) => e.currency)).size > 1) throw new Error('Movimentos do Etsy em mais de uma moeda')
      for (const e of got) if (![e.sequence_number, e.amount, e.balance, e.created_timestamp].every(Number.isInteger) || !e.currency) throw new Error('Movimento do Etsy sem saldo ou moeda')
      currency = got[0]?.currency ?? currency
      return got.map((e) => [e.sequence_number, e.created_timestamp, e.ledger_type ?? 'sem tipo', e.amount, e.balance])
    }

    let moves: Move[] = []
    if (prev?.moves?.length) {
      // só os novos, com 1 h de sobreposição: o último movimento conhecido tem de voltar a aparecer
      const last = prev.moves[prev.moves.length - 1]
      const from = last[1] - 3600
      if (now - from <= LEDGER_WINDOW) {
        const fresh = await read(from, now)
        if (!fresh.some((m) => m[0] === last[0])) throw new Error('O Etsy não devolveu movimentos já conhecidos da conta de pagamentos')
        moves = mergeMoves(prev.moves, fresh)
        if (!chained(moves)) moves = [] // falta algum pelo meio: lê o mês todo outra vez
      }
    }
    if (!moves.length) {
      // de 30 em 30 dias para trás (o Etsy limita o intervalo), até apanhar o último movimento antes do mês
      for (let i = 0, to = now; i < 6 && !moves.some((m) => m[1] * 1000 < month); i++) {
        moves = mergeMoves(await read(to - LEDGER_WINDOW, to), moves)
        to -= LEDGER_WINDOW
      }
      if (!moves.length) throw new Error('O Etsy não devolveu movimentos da conta de pagamentos')
    }
    // guarda o mês e o movimento imediatamente antes dele, que dá o saldo de abertura
    const first = moves.findIndex((m) => m[1] * 1000 >= month)
    const book = summarize(moves, month)
    moves = first < 0 ? moves.slice(-1) : moves.slice(Math.max(0, first - 1))
    const last = moves[moves.length - 1]
    return { cents: last[4], currency: currency || prev!.currency, entryAt: iso(last[1] * 1000), book, moves }
  },
  async listings(d) {
    const per: Stats = {}
    const { seen, count } = await pages<Listing>(d, `/application/shops/${await d.shopId()}/listings?state=active`, (l) => { per[l.listing_id] = stat(l) })
    if (seen < count * 0.98) throw new Error(`Leitura incompleta: ${seen} de ${count} anúncios`)
    return { per, base: await d.weekBase() }
  },
}

export const isDue = (rows: Row[], now: number) => {
  const lock = rows.find((r) => r.key === 'lock')
  return !!lock && Date.parse(lock.next_at) <= now && rows.some((r) => r.key !== 'lock' && Date.parse(r.next_at) <= now)
}

/** Lê do Etsy o que já está na hora. Devolve as fontes lidas, ou null se outro servidor já está a tratar disso. */
export async function tick(d: Deps, only: readonly SourceKey[] = SOURCE_KEYS): Promise<SourceKey[] | null> {
  const stamp = iso(d.now())
  if (!(await d.claim(stamp, stamp, iso(d.now() + LEASE)))) return null
  const done: SourceKey[] = []
  let free = d.now()
  try {
    // lido depois de ter o lock: o que outro acabou de ler já não está na hora
    const rows = await d.meta()
    for (const key of only) {
      const row = rows.find((r) => r.key === key)
      if (!row || Date.parse(row.next_at) > d.now()) continue
      const tried = d.now()
      try {
        const value = JSON.parse(JSON.stringify(await READ[key](d, row))) as Values[typeof key]
        const same = isDeepStrictEqual(value, await d.value(key, row.changed_at))
        await d.save(key, {
          read_at: iso(tried), tried_at: iso(tried), next_at: iso(tried + nextDelay(key, d.quota()) * 1000), failures: 0, error: null,
          ...(same ? {} : { value, changed_at: iso(d.now()) }),
        })
        done.push(key)
      } catch (e) {
        const { status, retryAfter = null } = e as { status?: number; retryAfter?: number | null }
        const failures = row.failures + 1
        console.error(`kpis ao vivo: ${key} falhou (${failures}ª vez)`, e)
        // o valor anterior fica; o painel mostra-o como desatualizado
        await d.save(key, { tried_at: iso(tried), next_at: iso(d.now() + backoff(failures, retryAfter) * 1000), failures, error: publicError(e) })
        if (status === 429) {
          // limite do Etsy: pára tudo, não só esta fonte
          free = d.now() + backoff(failures, retryAfter) * 1000
          break
        }
      }
    }
  } finally {
    await d.release(stamp, iso(Math.max(free, d.now())), d.quota())
  }
  return done
}

/** Texto curto para o painel, sem o corpo da resposta do Etsy. */
export function publicError(e: unknown): string {
  const { status, message } = e as { status?: number; message?: string }
  if (status === 429) return 'o Etsy pediu para abrandar (limite de pedidos)'
  if (status === 401 || status === 403) return `o Etsy recusou o acesso (${status})`
  if (status) return `o Etsy respondeu com erro ${status}`
  return (message ?? 'erro desconhecido').split('\n')[0].slice(0, 120)
}
