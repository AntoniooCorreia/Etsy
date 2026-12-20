import { createHash, randomBytes } from 'node:crypto'
import { db, getSetting, setSetting } from './db'
import { env } from './env'
import { etsyFetch, etsyShopId } from './etsy'

/* ---------- Configuração ---------- */

export type TelegramState = {
  chat_id?: number
  chat_name?: string
  bot_username?: string
  pair_code?: string
  last_digest_at?: string
}

const KEY = 'telegram'
export const tgToken = () => process.env.TELEGRAM_BOT_TOKEN || ''
export const tgConfigured = () => !!tgToken()
/** Segredo do webhook derivado do token (o Telegram envia-o no cabeçalho X-Telegram-Bot-Api-Secret-Token). */
export const tgWebhookSecret = () => createHash('sha256').update(`motor-digital:${tgToken()}`).digest('hex').slice(0, 48)
export const tgWebhookUrl = () => `${env.siteUrl()}/api/telegram`

export async function tgState(): Promise<TelegramState> {
  return (await getSetting<TelegramState>(KEY)) ?? {}
}
async function saveState(patch: Partial<TelegramState>) {
  await setSetting(KEY, { ...(await tgState()), ...patch })
}

async function api<T = unknown>(method: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${tgToken()}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const json = (await res.json()) as { ok: boolean; result: T; description?: string }
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`)
  return json.result
}

/** Liga o bot: confirma o token, regista o webhook e gera um código de emparelhamento. */
export async function tgSetup() {
  const me = await api<{ username: string }>('getMe')
  await api('setWebhook', {
    url: tgWebhookUrl(),
    secret_token: tgWebhookSecret(),
    allowed_updates: ['message'],
    drop_pending_updates: true,
  })
  await api('setMyCommands', {
    commands: [
      { command: 'resumo', description: 'Resumo da loja agora' },
      { command: 'produtos', description: 'Últimos produtos feitos' },
      { command: 'vendas', description: 'Vendas dos últimos 7 dias' },
      { command: 'ajuda', description: 'O que posso fazer' },
    ],
  })
  const pair_code = randomBytes(9).toString('base64url')
  await saveState({ bot_username: me.username, pair_code })
  return { username: me.username, link: `https://t.me/${me.username}?start=${pair_code}` }
}

export async function tgDisconnect() {
  if (tgConfigured()) await api('deleteWebhook').catch(() => null)
  await setSetting(KEY, null)
}

/* ---------- Envio ---------- */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Divide em blocos de até ~3800 caracteres pelas quebras de linha (limite do Telegram: 4096). */
function chunks(text: string, max = 3800) {
  const out: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    if (cur.length + line.length + 1 > max && cur) {
      out.push(cur)
      cur = ''
    }
    cur += (cur ? '\n' : '') + line
  }
  if (cur) out.push(cur)
  return out
}

export async function tgSend(text: string, chatId?: number) {
  const id = chatId ?? (await tgState()).chat_id
  if (!id) throw new Error('O Telegram ainda não está ligado a nenhum chat.')
  for (const part of chunks(text)) {
    await api('sendMessage', { chat_id: id, text: part, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
  }
}

/* ---------- Dados ---------- */

const TZ = 'Europe/Lisbon'
const day = 86_400_000

/** Diferença (ms) entre a hora de Lisboa e UTC num dado instante. */
function tzOffset(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  )
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000
}
/** 00:00 de Lisboa do dia de `d`. */
export function lisbonDayStart(d = new Date()) {
  const local = new Date(d.getTime() + tzOffset(d))
  const mid = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  return new Date(mid - tzOffset(new Date(mid)))
}
/** AAAA-MM-DD em Lisboa. */
const lisbonDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
const hhmm = (d: Date | string) => new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d))
const dayLabel = (d: Date) => new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, day: 'numeric', month: 'short' }).format(d)

const money = (n: number, currency: string) => new Intl.NumberFormat('pt-PT', { style: 'currency', currency }).format(n)

/** Moeda da loja (a dos anúncios sincronizados do Etsy). */
async function shopCurrency() {
  const { data } = await db().from('inventory').select('currency').not('currency', 'is', null).limit(1)
  return (data?.[0]?.currency as string | undefined) ?? 'EUR'
}

const STATUS: Record<string, string> = {
  ready: 'na fila',
  sending: 'a enviar',
  draft: 'rascunho',
  publish: 'a publicar',
  active: 'publicado',
  inactive: 'desativado',
  sold_out: 'esgotado',
  expired: 'expirado',
  removed: 'removido',
  edit: 'em edição',
  failed: 'erro',
  archived: 'arquivado',
}

type Row = {
  id: string
  short_name: string | null
  title: string
  family: string | null
  niche: string | null
  price: number
  status: string
  expectation: string | null
  rationale: string | null
  etsy_listing_id: number | null
  etsy_error: string | null
  created_at: string
  /** estado lido agora no Etsy (null se não foi possível) */
  etsy_state?: string | null
}
const COLS = 'id,short_name,title,family,niche,price,status,expectation,rationale,etsy_listing_id,etsy_error,created_at'

/** Estado real no Etsy (active/draft/inactive…), em lotes de 100. Falha em silêncio: fica o estado da base de dados. */
async function withEtsyState(rows: Row[]) {
  const ids = rows.map((r) => r.etsy_listing_id).filter((x): x is number => !!x)
  const state = new Map<number, string>()
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const res = (await etsyFetch(`/application/listings/batch?listing_ids=${ids.slice(i, i + 100).join(',')}`)) as {
        results: { listing_id: number; state: string }[]
      }
      for (const l of res.results ?? []) state.set(Number(l.listing_id), l.state)
    }
  } catch (e) {
    console.error('telegram etsy state', e)
  }
  return rows.map((r) => ({ ...r, etsy_state: r.etsy_listing_id ? state.get(Number(r.etsy_listing_id)) ?? null : null }))
}

const realStatus = (r: Row) => r.etsy_state ?? r.status

/** Frases de processo ("a rever antes de publicar"…) não fazem sentido num anúncio já publicado. */
function cleanExpectation(r: Row) {
  if (!r.expectation) return null
  if (realStatus(r) !== 'active') return r.expectation
  const kept = r.expectation
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !/(a rever|rever pel|antes de publicar|por aprovar|aguarda aprova)/i.test(s))
    .join(' ')
    .trim()
  return kept || null
}

function familyOf(r: Row) {
  if (r.family) return r.family
  const m = r.niche?.match(/^\[([^\]]+)\]/)
  return m ? m[1] : null
}

function productLine(r: Row, currency: string, withTime = true) {
  const name = esc(r.short_name || r.title.slice(0, 60))
  const fam = familyOf(r)
  const st = realStatus(r)
  const label = (STATUS[st] ?? st) + (r.etsy_state ? '' : r.etsy_listing_id ? ' (estado do painel)' : '')
  const head = `• ${withTime ? `${hhmm(r.created_at)} · ` : ''}<b>${name}</b>${fam ? ` · ${esc(fam)}` : ''} · ${money(Number(r.price), currency)} · ${label}`
  const lines = [head]
  const exp = cleanExpectation(r)
  if (exp) lines.push(`   🎯 ${esc(exp)}`)
  if (r.rationale) lines.push(`   💡 ${esc(r.rationale)}`)
  if ((st === 'failed' || r.status === 'failed') && r.etsy_error) lines.push(`   ⚠️ ${esc(r.etsy_error.slice(0, 160))}`)
  return lines.join('\n')
}

/** Produtos do próprio dia (Lisboa): criados hoje ou registados como publicados hoje. */
async function productsOfDay(dayStart: Date) {
  const { data: made } = await db().from('listings').select(COLS).gte('created_at', dayStart.toISOString()).limit(60)
  const { data: log } = await db().from('product_log').select('listing_id').eq('published_on', lisbonDate(dayStart)).limit(60)
  const have = new Set((made ?? []).map((r) => r.id as string))
  const extraIds = (log ?? []).map((r) => r.listing_id as string).filter((id) => id && !have.has(id))
  const { data: pub } = extraIds.length ? await db().from('listings').select(COLS).in('id', extraIds) : { data: [] }
  const rows = [...((made ?? []) as Row[]), ...((pub ?? []) as Row[])].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return withEtsyState(rows)
}

/* ---------- Vendas: encomendas reais do Etsy ---------- */

type Money = { amount: number; divisor: number; currency_code: string }
type Receipt = {
  receipt_id: number
  status?: string
  created_timestamp?: number
  create_timestamp?: number
  subtotal?: Money
  grandtotal?: Money
  transactions?: { listing_id: number | null; quantity: number }[]
}
const val = (m?: Money) => (m ? m.amount / m.divisor : 0)

/**
 * Encomendas do Etsy (receipts) entre duas datas. A receita é o subtotal da encomenda: o que o comprador pagou pelos
 * artigos depois dos descontos/promoções, sem impostos. É o que o Shop Manager mostra; o preço das transações é o de
 * tabela, antes do desconto, e por isso não serve para a receita.
 */
async function etsyOrders(from: Date, to: Date) {
  const shopId = await etsyShopId()
  const out: Receipt[] = []
  const min = Math.floor(from.getTime() / 1000)
  const max = Math.floor(to.getTime() / 1000)
  for (let offset = 0; offset < 2000; offset += 100) {
    const page = (await etsyFetch(
      `/application/shops/${shopId}/receipts?min_created=${min}&max_created=${max}&limit=100&offset=${offset}`,
    )) as { count: number; results: Receipt[] }
    out.push(...(page.results ?? []))
    if (!page.results?.length || offset + 100 >= page.count) break
  }
  return out.filter((r) => !/cancel|fully refunded/i.test(r.status ?? ''))
}

type SalesSummary = { orders: number; items: number; revenue: number; currency: string; listingIds: number[]; source: 'etsy' | 'tabela' }

function summarize(receipts: Receipt[], fallbackCurrency: string): SalesSummary {
  const listingIds: number[] = []
  let items = 0
  for (const r of receipts)
    for (const t of r.transactions ?? []) {
      items += t.quantity ?? 1
      if (t.listing_id) for (let i = 0; i < (t.quantity ?? 1); i++) listingIds.push(Number(t.listing_id))
    }
  return {
    orders: receipts.length,
    items,
    revenue: receipts.reduce((s, r) => s + val(r.subtotal), 0),
    currency: receipts.find((r) => r.subtotal)?.subtotal?.currency_code ?? fallbackCurrency,
    listingIds,
    source: 'etsy',
  }
}

/** Plano B se o Etsy não responder: tabela shop.sales (preço de tabela, sem descontos). */
async function salesFromTable(from: Date, to: Date, currency: string): Promise<SalesSummary> {
  const { data, error } = await db()
    .from('sales')
    .select('listing_id, quantity, amount')
    .gte('sold_at', from.toISOString())
    .lt('sold_at', to.toISOString())
    .limit(5000)
  if (error) throw error
  const rows = data ?? []
  return {
    orders: rows.length,
    items: rows.reduce((s, r) => s + (r.quantity ?? 1), 0),
    revenue: rows.reduce((s, r) => s + Number(r.amount ?? 0), 0),
    currency,
    listingIds: rows.flatMap((r) => Array(r.quantity ?? 1).fill(Number(r.listing_id))),
    source: 'tabela',
  }
}

/** Vendas de vários períodos com uma só leitura ao Etsy. */
async function salesPeriods(periods: Record<string, [Date, Date]>) {
  const currency = await shopCurrency()
  const all = Object.values(periods)
  const from = new Date(Math.min(...all.map(([a]) => a.getTime())))
  const to = new Date(Math.max(...all.map(([, b]) => b.getTime())))
  const out: Record<string, SalesSummary> = {}
  try {
    const receipts = await etsyOrders(from, to)
    const at = (r: Receipt) => (r.created_timestamp ?? r.create_timestamp ?? 0) * 1000
    for (const [k, [a, b]] of Object.entries(periods))
      out[k] = summarize(
        receipts.filter((r) => at(r) >= a.getTime() && at(r) < b.getTime()),
        currency,
      )
  } catch (e) {
    console.error('telegram etsy receipts', e)
    for (const [k, [a, b]] of Object.entries(periods)) out[k] = await salesFromTable(a, b, currency)
  }
  return { currency, ...out } as { currency: string } & Record<string, SalesSummary>
}

const salesText = (s: SalesSummary) =>
  s.source === 'tabela'
    ? `${s.items} artigo${s.items === 1 ? '' : 's'} vendido${s.items === 1 ? '' : 's'} · ${money(s.revenue, s.currency)}` // a tabela tem transações, não encomendas
    : `${s.orders} encomenda${s.orders === 1 ? '' : 's'}${s.items !== s.orders ? ` (${s.items} artigos)` : ''} · ${money(s.revenue, s.currency)}`

async function motorListingIds() {
  const { data } = await db().from('listings').select('etsy_listing_id').not('etsy_listing_id', 'is', null).limit(5000)
  return new Set((data ?? []).map((r) => Number(r.etsy_listing_id)))
}

/* ---------- Mensagens ---------- */

export async function buildDigest({ now = new Date() }: { now?: Date } = {}) {
  const today = lisbonDayStart(now)
  const yesterday = lisbonDayStart(new Date(today.getTime() - day / 2))
  const currency = await shopCurrency()

  const products = await productsOfDay(today)

  const [sales, mine] = await Promise.all([
    salesPeriods({ today: [today, now], yesterday: [yesterday, today], week: [new Date(now.getTime() - 7 * day), now] }),
    motorListingIds(),
  ])
  const newWeek = sales.week.listingIds.filter((id) => mine.has(id)).length

  const { count: cuts } = await db()
    .from('pruner_log')
    .select('id', { count: 'exact', head: true })
    .eq('action', 'renew_off')
    .gte('at', yesterday.toISOString())

  const { data: notes } = await db().from('bot_messages').select('id,text').eq('direction', 'note').is('sent_at', null).order('at').limit(20)
  const { count: unread } = await db()
    .from('bot_messages')
    .select('id', { count: 'exact', head: true })
    .eq('direction', 'in')
    .is('handled_at', null)

  const byStatus = products.reduce<Record<string, number>>((a, r) => ((a[realStatus(r)] = (a[realStatus(r)] ?? 0) + 1), a), {})

  const out: string[] = []
  out.push(`<b>☀️ Bom dia! Resumo da loja · ${dayLabel(today)}, ${hhmm(now)}</b>`)
  out.push('')
  if (products.length) {
    const st = Object.entries(byStatus).map(([k, v]) => `${v} ${STATUS[k] ?? k}`).join(' · ')
    out.push(`<b>📦 Lote de hoje: ${products.length} produto${products.length > 1 ? 's' : ''}</b> (${st})`)
    out.push(...products.map((r) => productLine(r, currency)))
  } else {
    out.push('<b>📦 Ainda não há produtos do lote de hoje.</b>')
  }
  out.push('')
  out.push(`<b>💰 Vendas</b>${sales.today.source === 'tabela' ? ' <i>(Etsy indisponível: preço de tabela, sem descontos)</i>' : ''}`)
  out.push(`Hoje até às ${hhmm(now)}: ${salesText(sales.today)}`)
  out.push(`Ontem: ${salesText(sales.yesterday)}`)
  out.push(`7 dias: ${salesText(sales.week)} · dos produtos novos: ${newWeek}`)
  if (cuts) out.push(`<b>🧹 Limpeza</b> renovação desligada em ${cuts} anúncio${cuts > 1 ? 's' : ''} desde ontem`)
  if (notes?.length) {
    out.push('')
    out.push('<b>🧠 O que estou a pensar</b>')
    out.push(...notes.map((n) => esc(n.text)))
  }
  if (unread) out.push(`\n📥 ${unread} mensagem${unread > 1 ? 'ns' : ''} tua${unread > 1 ? 's' : ''} à espera do próximo lote.`)
  out.push(`\n<a href="${env.siteUrl()}/admin/anuncios">Abrir o painel</a>`)

  return { text: out.join('\n'), noteIds: (notes ?? []).map((n) => n.id) }
}

/** Resumo da manhã (cron). Marca as notas como enviadas. */
export async function sendDigest() {
  const state = await tgState()
  if (!tgConfigured() || !state.chat_id) return { skipped: 'telegram não ligado' }
  const { text, noteIds } = await buildDigest()
  await tgSend(text, state.chat_id)
  const now = new Date().toISOString()
  if (noteIds.length) await db().from('bot_messages').update({ sent_at: now }).in('id', noteIds)
  await db().from('bot_messages').insert({ direction: 'out', text, sent_at: now })
  await saveState({ last_digest_at: now })
  return { sent: true, notes: noteIds.length }
}

async function recentProducts() {
  const currency = await shopCurrency()
  const { data } = await db().from('listings').select(COLS).order('created_at', { ascending: false }).limit(12)
  const rows = await withEtsyState((data ?? []) as Row[])
  return rows.length
    ? `<b>📦 Últimos produtos</b>\n${rows.map((r) => `${productLine(r, currency, false)}\n   🕒 ${dayLabel(new Date(r.created_at))} ${hhmm(r.created_at)}`).join('\n')}`
    : 'Ainda não há produtos.'
}

async function salesReport() {
  const now = new Date()
  const [s, mine] = await Promise.all([salesPeriods({ week: [new Date(now.getTime() - 7 * day), now] }), motorListingIds()])
  const per = new Map<number, number>()
  for (const id of s.week.listingIds) per.set(id, (per.get(id) ?? 0) + 1)
  const top = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const { data: inv } = await db().from('inventory').select('listing_id,title').in('listing_id', top.map(([id]) => id))
  const name = new Map((inv ?? []).map((r) => [Number(r.listing_id), r.title as string]))
  const lines = top.map(([id, n]) => `• ${n}× ${esc((name.get(id) ?? String(id)).slice(0, 70))}${mine.has(id) ? ' 🆕' : ''}`)
  return [
    `<b>💰 Últimos 7 dias:</b> ${salesText(s.week)}${s.week.source === 'tabela' ? ' <i>(preço de tabela)</i>' : ''}`,
    `Dos produtos novos (motor): ${s.week.listingIds.filter((id) => mine.has(id)).length}`,
    lines.length ? `\n<b>Mais vendidos</b>\n${lines.join('\n')}` : '',
  ].join('\n')
}

const HELP = [
  '<b>Gestor da loja</b>',
  'Todas as manhãs mando-te o resumo: o que foi feito, a expectativa de cada produto e o que estou a pensar.',
  '',
  '/resumo: resumo agora (lote de hoje e vendas)',
  '/produtos: últimos produtos feitos',
  '/vendas: vendas dos últimos 7 dias',
  '',
  'Qualquer outra mensagem fica guardada para o gestor ler no próximo lote (ex.: "menos jogos de festa, mais wall art").',
].join('\n')

/* ---------- Webhook ---------- */

type Update = { message?: { chat: { id: number; first_name?: string; username?: string }; text?: string } }

export async function handleUpdate(update: Update) {
  const msg = update.message
  if (!msg?.text) return
  const chatId = msg.chat.id
  const text = msg.text.trim()
  const state = await tgState()

  // Emparelhamento: /start <código> vindo do link do painel
  if (text.startsWith('/start')) {
    const code = text.split(/\s+/)[1]
    if (state.chat_id === chatId) return tgSend(HELP, chatId)
    if (code && state.pair_code && code === state.pair_code) {
      await saveState({ chat_id: chatId, chat_name: msg.chat.username ?? msg.chat.first_name, pair_code: undefined })
      return tgSend(`✅ Ligado! A partir de amanhã recebes aqui o resumo da manhã.\n\n${HELP}`, chatId)
    }
    return // desconhecidos são ignorados
  }

  if (state.chat_id !== chatId) return // só respondo ao António

  const cmd = text.split(/[\s@]/)[0].toLowerCase()
  if (cmd === '/resumo') return tgSend((await buildDigest()).text, chatId)
  if (cmd === '/produtos') return tgSend(await recentProducts(), chatId)
  if (cmd === '/vendas') return tgSend(await salesReport(), chatId)
  if (cmd === '/ajuda' || cmd === '/help') return tgSend(HELP, chatId)

  await db().from('bot_messages').insert({ direction: 'in', text })
  return tgSend('📝 Anotado. O gestor lê isto no próximo lote e responde no resumo da manhã.', chatId)
}
