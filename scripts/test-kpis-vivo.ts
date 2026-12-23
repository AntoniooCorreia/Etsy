/** Testes dos KPIs ao vivo: leitor do Etsy, cadências, provas dos vencedores e ausência de IA. Sem rede. npm run test:kpis-vivo */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { assemble, weekTraffic } from '../lib/kpis-live'
import { SOURCES, SOURCE_KEYS, ago, backoff, freshness, nextDelay, sortWinners, type SourceKey, type Winner } from '../lib/kpis-live-shared'
import { isDue, tick, type Deps, type Row, type Values } from '../lib/kpis-worker'
import { handleWinner, parseListingRef } from '../lib/winners'
import { DEFAULT_SETTINGS } from '../lib/team'

let n = 0
const t = async (name: string, fn: () => unknown) => { await fn(); n++; console.log('ok', name) }
const T0 = Date.parse('2026-12-22T11:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const money = (v: number) => ({ amount: Math.round(v * 100), divisor: 100 })
const receipt = (id: number, at: string, price: number, listing = 1, status = 'Completed') => ({
  receipt_id: id, status, is_paid: true, created_timestamp: Date.parse(at) / 1000, total_price: money(price), discount_amt: money(0), subtotal: money(price), transactions: [{ listing_id: listing, quantity: 1 }],
})

const entry = (seq: number, at: string, amount: number, balance: number, o = {}) => ({ entry_id: seq, ledger_id: 5, sequence_number: seq, amount, balance, currency: 'EUR', created_timestamp: Date.parse(at) / 1000, ledger_type: 'x', ...o })

/** Etsy e base de dados de mentira, com relógio próprio. O claim imita o UPDATE condicional do Postgres. */
function world() {
  const rows = new Map<string, Row & { value?: unknown }>(['lock', ...SOURCE_KEYS].map((key) => [key, { key: key as Row['key'], changed_at: null, read_at: null, tried_at: null, next_at: iso(T0), failures: 0, error: null }]))
  const w = {
    now: T0, calls: [] as string[], fail: null as null | ((path: string) => unknown), quota: null as null | { limit: number; remaining: number },
    receipts: [receipt(1, '2026-11-25T10:00:00Z', 6), receipt(2, '2026-12-20T10:00:00Z', 9)] as ReturnType<typeof receipt>[],
    listings: Array.from({ length: 991 }, (_, i) => ({ listing_id: i + 1, state: 'active', views: 10, num_favorers: 1 })),
    entries: [entry(0, '2026-11-29T09:00:00Z', 0, 0), entry(1, '2026-12-20T09:00:00Z', 900, 900), entry(2, '2026-12-21T09:00:00Z', -100, 800)],
    rows,
    row: (k: string) => rows.get(k)!,
    deps: {} as Deps,
  }
  w.deps = {
    now: () => w.now,
    meta: async () => [...rows.values()].map(({ value: _v, ...r }) => ({ ...r })),
    value: async (k) => (rows.get(k)!.value ?? null) as never,
    claim: async (stamp, now, until) => {
      const l = rows.get('lock')!
      if (l.next_at > now) return false
      Object.assign(l, { tried_at: stamp, next_at: until })
      return true
    },
    release: async (stamp, next) => { const l = rows.get('lock')!; if (l.tried_at === stamp) l.next_at = next },
    save: async (k, patch) => { Object.assign(rows.get(k)!, patch) },
    get: async (path) => {
      w.calls.push(path)
      const e = w.fail?.(path)
      if (e) throw e
      const q = new URL(path, 'https://x').searchParams
      const [off, lim] = [Number(q.get('offset') ?? 0), Number(q.get('limit') ?? 100)]
      if (path.includes('/receipts')) {
        const hit = w.receipts.filter((r) => r.created_timestamp >= Number(q.get('min_created') ?? 0))
        return { count: hit.length, results: hit.slice(off, off + lim) }
      }
      if (path.includes('/ledger-entries')) {
        assert.ok(Number(q.get('max_created')) - Number(q.get('min_created')) <= 31 * 86_400, 'intervalo grande demais')
        const hit = w.entries.filter((e) => e.created_timestamp >= Number(q.get('min_created')) && e.created_timestamp <= Number(q.get('max_created')))
        return { count: hit.length, results: hit.slice(off, off + lim) }
      }
      if (path.includes('/batch')) return { results: w.listings.filter((l) => q.get('listing_ids')!.split(',').includes(String(l.listing_id))) }
      if (path.includes('/listings')) return { count: w.listings.length, results: w.listings.slice(off, off + lim) }
      return { num_favorers: 50, transaction_sold_count: 4463, listing_active_count: 991 }
    },
    shopId: async () => 7,
    quota: () => w.quota,
    trackedIds: async () => Array.from({ length: 120 }, (_, i) => i + 1),
    weekBase: async () => ({ day: '2026-12-15', per: { 1: [4, 1], 2: [10, 2] } }),
  }
  return w
}

async function main() {
  await t('50 espectadores ao mesmo tempo dão uma só leitura do Etsy', async () => {
    const w = world()
    const r = await Promise.all(Array.from({ length: 50 }, () => tick(w.deps)))
    assert.equal(r.filter(Boolean).length, 1)
    assert.deepEqual(r.find(Boolean), [...SOURCE_KEYS])
    assert.equal(w.calls.length, 1 + 1 + 2 + 1 + 10)
    assert.equal(isDue(await w.deps.meta(), w.now), false)
  })

  await t('24 h com alguém sempre a ver: menos de 6 000 pedidos e no máximo 16 num minuto', async () => {
    const w = world()
    const perMinute: number[] = []
    for (let s = 0; s < 86_400; s += 5) {
      w.now = T0 + s * 1000
      const before = w.calls.length
      if (isDue(await w.deps.meta(), w.now)) await tick(w.deps)
      const m = Math.floor(s / 60)
      perMinute[m] = (perMinute[m] ?? 0) + w.calls.length - before
    }
    const planned = SOURCE_KEYS.reduce((sum, k) => sum + (86_400 / SOURCES[k].every) * SOURCES[k].requests, 0)
    console.log(`   ${w.calls.length} pedidos num dia (planeado ${planned}), média ${(w.calls.length / 1440).toFixed(1)}/min, pico ${Math.max(...perMinute)}/min`)
    assert.ok(w.calls.length < 6000 && w.calls.length <= planned * 1.02)
    assert.ok(Math.max(...perMinute) <= 16)
  })

  await t('encomendas: depois da primeira leitura só pede as alteradas; cancelada sai, nova entra', async () => {
    const w = world()
    await tick(w.deps)
    const v = () => w.row('orders').value as Values['orders']
    assert.deepEqual(v().orders.map((o) => o.id), [1, 2])
    const changed = w.row('orders').changed_at
    w.now += 121_000
    w.calls = []
    await tick(w.deps)
    assert.match(w.calls[0], /min_last_modified=/)
    assert.equal(w.row('orders').changed_at, changed) // nada mudou: a versão fica
    assert.equal(w.row('orders').read_at, iso(w.now))
    w.now += 121_000
    w.receipts = [receipt(2, '2026-12-20T10:00:00Z', 9, 1, 'Canceled'), receipt(3, '2026-12-22T11:00:10Z', 5)]
    await tick(w.deps)
    assert.deepEqual(v().orders.map((o) => o.id), [1, 3])
    assert.notEqual(w.row('orders').changed_at, changed)
    assert.doesNotMatch(JSON.stringify(v()), /buyer|name|email|address/i)
  })

  await t('saldo: o do movimento mais recente, venham as páginas por que ordem vierem; depois só lê os novos', async () => {
    const w = world()
    // 250 movimentos em 25 dias, do mais recente para o mais antigo
    w.entries = Array.from({ length: 250 }, (_, i) => entry(250 - i, iso(T0 - i * 8_640_000), 10, (250 - i) * 10))
    await tick(w.deps)
    const v = () => w.row('ledger').value as Values['ledger']
    assert.deepEqual([v().cents, v().currency, v().entryAt], [2500, 'EUR', iso(T0)])
    assert.equal(v().book!.closing, 2500)
    assert.equal(w.calls.filter((c) => c.includes('ledger')).length, 3)
    w.now += 901_000
    w.calls = []
    w.entries.push(entry(251, iso(w.now), -2600, -100))
    await tick(w.deps)
    assert.equal(w.calls.filter((c) => c.includes('ledger')).length, 1)
    assert.equal(v().cents, -100)
    assert.doesNotMatch(JSON.stringify(v()), /entry_id|reference|description/)
  })

  await t('saldo: recua até ao último movimento; sem movimentos, sem moeda ou com dois livros dá erro e nunca zero', async () => {
    const w = world()
    w.entries = [entry(9, '2026-10-01T09:00:00Z', 100, 4321)]
    await tick(w.deps)
    assert.equal((w.row('ledger').value as Values['ledger']).cents, 4321)
    const bad: [ReturnType<typeof entry>[], RegExp][] = [
      [[], /não devolveu movimentos/],
      [[entry(1, '2026-12-20T09:00:00Z', 1, 1), entry(2, '2026-12-20T09:00:00Z', 1, 1, { ledger_id: 6 })], /mais de um livro/],
      [[entry(1, '2026-11-20T09:00:00Z', 1, 1), entry(2, '2026-12-20T09:00:00Z', 1, 5)], /não encadeiam/],
      [[entry(1, '2026-12-20T09:00:00Z', 1, 1, { currency: '' })], /sem saldo ou moeda/],
    ]
    for (const [entries, error] of bad) {
      const x = world()
      x.entries = entries
      await tick(x.deps)
      assert.match(x.row('ledger').error!, error)
      assert.equal(x.row('ledger').value ?? null, null)
      assert.equal(x.row('orders').error, null)
    }
    // o último movimento conhecido desapareceu: fica o valor anterior, com erro
    w.entries = []
    w.now += 901_000
    await tick(w.deps)
    assert.match(w.row('ledger').error!, /não devolveu movimentos/)
    assert.equal((w.row('ledger').value as Values['ledger']).cents, 4321)
  })

  await t('erro do Etsy: guarda o valor anterior, regista o erro e espera cada vez mais', async () => {
    const w = world()
    await tick(w.deps)
    const before = w.row('orders').value
    w.fail = (p) => (p.includes('/receipts') ? Object.assign(new Error('segredo do corpo'), { status: 503 }) : null)
    const waits: number[] = []
    for (let i = 0; i < 4; i++) {
      w.now = Date.parse(w.row('orders').next_at)
      await tick(w.deps)
      waits.push((Date.parse(w.row('orders').next_at) - w.now) / 1000)
    }
    assert.deepEqual(waits, [60, 120, 240, 480])
    assert.equal(w.row('orders').value, before)
    assert.equal(w.row('orders').error, 'o Etsy respondeu com erro 503')
    assert.equal(w.row('shop').error, null) // as outras fontes continuam
    w.fail = null
    w.now = Date.parse(w.row('orders').next_at)
    await tick(w.deps)
    assert.deepEqual([w.row('orders').failures, w.row('orders').error], [0, null])
  })

  await t('429: pára todas as fontes durante o tempo que o Etsy pedir', async () => {
    const w = world()
    w.fail = () => Object.assign(new Error('x'), { status: 429, retryAfter: 900 })
    await tick(w.deps)
    assert.equal(w.calls.length, 1)
    w.now += 899_000
    assert.equal(isDue(await w.deps.meta(), w.now), false)
    assert.equal(await tick(w.deps), null)
    w.now += 1_000
    assert.equal(isDue(await w.deps.meta(), w.now), true)
  })

  await t('leitura incompleta ou vazia não substitui a boa', async () => {
    const w = world()
    await tick(w.deps)
    const real = w.deps.get
    w.deps.get = async (p) => { const r = (await real(p)) as { count?: number; results: unknown[] }; return p.includes('state=active') ? { count: r.count, results: r.results.slice(0, 50) } : r }
    w.now += 1_801_000
    await tick(w.deps)
    assert.match(w.row('listings').error!, /incompleta/)
    assert.equal(Object.keys((w.row('listings').value as Values['listings']).per).length, 991)
    w.deps.get = real
    w.receipts = []
    w.now += 7 * 3600_000 // já é leitura completa
    await tick(w.deps)
    assert.match(w.row('orders').error!, /zero encomendas/)
  })

  await t('quem morrer a meio não prende o leitor: ao fim de 90 s outro assume', async () => {
    const w = world()
    assert.equal(await w.deps.claim(iso(w.now), iso(w.now), iso(w.now + 90_000)), true)
    assert.equal(await tick(w.deps), null)
    w.now += 90_000
    assert.ok(await tick(w.deps))
  })

  await t('quota: abaixo de metade abranda, abaixo de 20% quase pára; espera respeita o retry-after', () => {
    const q = (remaining: number) => ({ limit: 10_000, remaining })
    assert.deepEqual([null, q(9000), q(4000), q(1000)].map((x) => nextDelay('orders', x)), [120, 120, 480, 3600])
    assert.equal(nextDelay('listings', q(1000)), 3600)
    assert.deepEqual([backoff(1), backoff(3), backoff(20), backoff(1, 5000)], [60, 240, 1800, 5000])
  })

  await t('estado de cada fonte: fresco, desatualizado, erro, sem leitura', () => {
    const s = (readAt: string | null, error: string | null = null) => ({ key: 'orders' as SourceKey, readAt, nextAt: iso(T0), error, every: 30 })
    assert.equal(freshness(s(iso(T0 - 40_000)), T0), 'fresco')
    assert.equal(freshness(s(iso(T0 - 91_000)), T0), 'desatualizado')
    assert.equal(freshness(s(iso(T0), 'x'), T0), 'erro')
    assert.equal(freshness(s(null), T0), 'sem_leitura')
    assert.deepEqual([ago(iso(T0 - 3000), T0), ago(iso(T0 + 900), T0), ago(iso(T0 - 125_000), T0), ago(null, T0)], ['há 3 s', 'há 0 s', 'há 2 min', 'nunca'])
  })

  await t('tráfego: soma os ativos; a diferença de 7 dias só usa anúncios com fotografia', () => {
    const x = weekTraffic({ per: { 1: [10, 1], 2: [10, 1], 3: [100, 5] }, base: { day: '2026-12-15', per: { 1: [4, 1], 2: [10, 2] } } })
    assert.deepEqual(x, { views: 120, favorers: 7, active: 3, week: { since: '2026-12-15', views: 6, favorers: -1 } })
    assert.equal(weekTraffic({ per: { 1: [1, 1] }, base: null }).week, null)
  })

  const inv = (listing_id: number, o = {}) => ({ listing_id, title: `Fundo ${listing_id}`, state: 'active', views: 40, favorers: 3, sales: 5, synced_at: '2026-12-22T06:27:00+00:00', winner_at: '2026-12-22T09:00:00Z', winner_by: 'muse' as const, winner_note: null, ...o })
  const build = (over: Partial<Parameters<typeof assemble>[0]> = {}) => {
    const rows: Row[] = SOURCE_KEYS.map((key) => ({ key, changed_at: 'a', read_at: '2026-12-22T10:59:40+00:00', tried_at: null, next_at: iso(T0), failures: 0, error: null }))
    const order = (id: number, at: string, listing: number, qty = 1) => ({ id, at, revenue: 9, items: [{ listing_id: listing, qty }] })
    return assemble({
      now: new Date(T0), rows, shop: null, ledger: null, stored: null, motor: [], inv: new Map(), copyAt: '2026-12-22T06:27:39+00:00', quota: null,
      data: { source: 'etsy', readAt: '2026-12-22T10:59:40Z', from: '2025-12-01T00:00:00Z', orders: [order(1, '2026-10-01T10:00:00.000Z', 11), order(2, '2026-12-01T10:00:00.000Z', 11, 2), order(3, '2026-12-22T09:00:00.000Z', 11)] },
      tracked: { per: { 11: [44, 4] } }, listings: { per: { 11: [42, 4], 12: [7, 0] }, base: { day: '2026-12-15', per: { 11: [30, 3] } } },
      winners: [inv(12, { sales: 0 }), inv(11), inv(13, { state: 'gone', views: null, sales: null })], ...over,
    })
  }

  await t('prova dos vencedores: leitura mais recente, vendas por janela, e null quando não se sabe', () => {
    const l = build()
    const [a, b, c] = l.winners
    assert.deepEqual([a.listing_id, a.views, a.views7, a.favorers, a.sales30, a.orders30, a.salesAll], [11, 44, 14, 4, 3, 2, 6]) // 5 da cópia + 1 posterior
    assert.deepEqual([b.listing_id, b.views, b.views7, b.sales30, b.salesAll], [12, 7, null, 0, 0])
    assert.deepEqual([c.listing_id, c.active, c.views, c.salesAll], [13, false, null, null])
    assert.deepEqual([l.today!.orders, l.today!.revenue], [1, 9])
    assert.equal(build({ winners: [] }).winners.length, 0) // ninguém apontado = lista vazia, sem escolhas do sistema
  })

  await t('sem encomendas do Etsy, vendas de 30 dias e de hoje ficam indisponíveis, não a zero', () => {
    const l = build({ data: { source: 'tabela', readAt: null, from: '', orders: [] } })
    assert.equal(l.today, null)
    assert.ok(l.winners.every((x) => x.sales30 === null && x.orders30 === null))
  })

  await t('a versão muda com os números e não com as horas', () => {
    const base = build()
    const later: Row[] = SOURCE_KEYS.map((key) => ({ key, changed_at: 'a', read_at: '2026-12-22T11:00:40+00:00', tried_at: null, next_at: iso(T0), failures: 0, error: null }))
    assert.equal(build({ now: new Date(T0 + 60_000), rows: later }).v, base.v)
    assert.notEqual(build({ ledger: { cents: 1, currency: 'EUR', entryAt: iso(T0) } }).v, base.v)
    assert.notEqual(build({ tracked: { per: { 11: [45, 4] } } }).v, base.v)
  })

  await t('ordem dos vencedores: vendas 30 dias, vendas sempre, views, favoritos', () => {
    const w = (name: string, sales30: number | null, salesAll: number, views: number, favorers: number) => ({ name, sales30, salesAll, views, favorers }) as Winner
    assert.deepEqual(sortWinners([w('e', null, 99, 99, 99), w('d', 1, 2, 5, 1), w('c', 1, 2, 5, 9), w('b', 1, 3, 0, 0), w('a', 2, 2, 0, 0)]).map((x) => x.name), ['a', 'b', 'c', 'd', 'e'])
  })

  await t('apontar vencedor: aceita número ou link do Etsy e nada mais', () => {
    assert.equal(parseListingRef(' 4641500411 '), 4641500411)
    assert.equal(parseListingRef('https://www.etsy.com/pt/listing/4641500411/color-wheel?ref=1'), 4641500411)
    assert.equal(parseListingRef('https://www.etsy.com/your/shops/me/listing-editor/edit/4641500411'), 4641500411)
    for (const bad of ['', 'abc', '12', 'https://evil.com/listing/4641500411', 'https://etsy.com.evil.com/listing/4641500411', '4641500411; drop']) assert.equal(parseListingRef(bad), null, bad)
  })

  await t('API dos vencedores: só o Muse escreve, com a sala aberta', async () => {
    Object.assign(process.env, { TEAM_TOKEN_MUSE: 'm'.repeat(40), TEAM_TOKEN_CLAUDE: 'c'.repeat(40) })
    const saved: unknown[] = []
    const post = (token: string | null, body: unknown, paused = false) =>
      handleWinner(new Request('http://x/', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }), {
        settings: async () => ({ ...DEFAULT_SETTINGS, paused }),
        set: async (...a) => { saved.push(a); return { ok: true, name: 'X' } },
      }).then((r) => r.status)
    const good = { anuncio: 4641500411, vencedor: true, nota: 'primeira  venda' }
    assert.equal(await post(null, good), 401)
    assert.equal(await post('c'.repeat(40), good), 403)
    assert.equal(await post('m'.repeat(40), good, true), 423)
    assert.equal(await post('m'.repeat(40), { ...good, anuncio: 'x' }), 400)
    assert.equal(await post('m'.repeat(40), { ...good, extra: 1 }), 400)
    assert.equal(await post('m'.repeat(40), { anuncio: good.anuncio }), 400)
    assert.equal(saved.length, 0)
    assert.equal(await post('m'.repeat(40), good), 200)
    assert.deepEqual(saved, [['muse', 4641500411, true, 'primeira venda']])
  })

  await t('sem IA: nada do que a atualização carrega chega a um modelo, e ao Etsy só se fazem leituras', () => {
    const seen = new Set<string>()
    const packages = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const src = readFileSync(file, 'utf8')
      for (const m of src.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
        const spec = m[1]
        if (!/^(@\/|\.)/.test(spec)) { packages.add(spec); continue }
        const base = spec.startsWith('@/') ? join(process.cwd(), spec.slice(2)) : join(dirname(file), spec)
        const hit = ['.ts', '.tsx', '/index.ts', ''].map((e) => base + e).find((p) => existsSync(p) && /\.(tsx?|css)$/.test(p))
        assert.ok(hit, `${file}: não encontrei ${spec}`)
        if (!hit.endsWith('.css')) visit(hit)
      }
    }
    for (const f of ['app/api/admin/kpis/route.ts', 'app/api/sala/vencedores/route.ts', 'app/admin/office/use-live.ts', 'app/admin/office/kpi-live.tsx']) visit(join(process.cwd(), f))
    const files = [...seen].map((f) => relative(process.cwd(), f))
    console.log(`   ${files.length} ficheiros; pacotes: ${[...packages].filter((p) => !p.startsWith('node:')).sort().join(', ')}`)
    assert.ok(files.includes('lib/kpis-worker.ts') && files.includes('lib/etsy.ts'))
    assert.deepEqual(files.filter((f) => /claude|gemini|pipeline|autopilot|pruner|telegram/.test(f)), [])
    assert.deepEqual([...packages].filter((p) => /anthropic|openai|google|gemini|\bai\b|langchain/i.test(p)), [])
    for (const f of seen) assert.doesNotMatch(readFileSync(f, 'utf8'), /api\.anthropic\.com|generativelanguage|api\.openai\.com/, f)
    for (const f of ['lib/kpis-worker.ts', 'lib/kpis-live.ts']) assert.doesNotMatch(readFileSync(f, 'utf8'), /method:|payouts?\b|bank|sendListing|publishListing|syncTaxonomies/, f)
  })

  console.log(`${n} testes ok`)
}
main().catch((e) => { console.error(e); process.exit(1) })
