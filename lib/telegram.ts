import { createHash, randomBytes } from 'node:crypto'
import { db, getSetting, setSetting } from './db'
import { env } from './env'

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

const money = (n: number) => `$${n.toFixed(2)}`
const STATUS: Record<string, string> = {
  ready: 'na fila',
  sending: 'a enviar',
  draft: 'rascunho',
  publish: 'a publicar',
  active: 'publicado',
  failed: 'erro',
  archived: 'arquivado',
}

type Row = {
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
}

function familyOf(r: Row) {
  if (r.family) return r.family
  const m = r.niche?.match(/^\[([^\]]+)\]/)
  return m ? m[1] : null
}

function productLine(r: Row) {
  const name = esc(r.short_name || r.title.slice(0, 60))
  const fam = familyOf(r)
  const head = `• <b>${name}</b>${fam ? ` · ${esc(fam)}` : ''} · ${money(Number(r.price))} · ${STATUS[r.status] ?? r.status}`
  const lines = [head]
  if (r.expectation) lines.push(`   🎯 ${esc(r.expectation)}`)
  if (r.rationale) lines.push(`   💡 ${esc(r.rationale)}`)
  if (r.status === 'failed' && r.etsy_error) lines.push(`   ⚠️ ${esc(r.etsy_error.slice(0, 160))}`)
  return lines.join('\n')
}

async function salesBetween(from: Date, to = new Date()) {
  const { data, error } = await db()
    .from('sales')
    .select('listing_id, quantity, amount')
    .gte('sold_at', from.toISOString())
    .lt('sold_at', to.toISOString())
    .limit(5000)
  if (error) throw error
  const rows = data ?? []
  return {
    rows,
    count: rows.reduce((s, r) => s + (r.quantity ?? 1), 0),
    amount: rows.reduce((s, r) => s + Number(r.amount ?? 0), 0),
  }
}

async function motorListingIds() {
  const { data } = await db().from('listings').select('etsy_listing_id').not('etsy_listing_id', 'is', null).limit(5000)
  return new Set((data ?? []).map((r) => Number(r.etsy_listing_id)))
}

const day = 86_400_000

/* ---------- Mensagens ---------- */

export async function buildDigest({ since }: { since?: Date } = {}) {
  const state = await tgState()
  const from = since ?? (state.last_digest_at ? new Date(state.last_digest_at) : new Date(Date.now() - day))
  const now = new Date()

  const { data: made } = await db()
    .from('listings')
    .select('short_name,title,family,niche,price,status,expectation,rationale,etsy_listing_id,etsy_error')
    .gte('created_at', from.toISOString())
    .order('created_at', { ascending: true })
    .limit(60)
  const products = (made ?? []) as Row[]

  const [sDay, sWeek, mine] = await Promise.all([salesBetween(from, now), salesBetween(new Date(now.getTime() - 7 * day), now), motorListingIds()])
  const newSales = sWeek.rows.filter((r) => mine.has(Number(r.listing_id)))

  const { count: cuts } = await db()
    .from('pruner_log')
    .select('id', { count: 'exact', head: true })
    .eq('action', 'renew_off')
    .gte('at', from.toISOString())

  const { data: notes } = await db().from('bot_messages').select('id,text').eq('direction', 'note').is('sent_at', null).order('at').limit(20)
  const { count: unread } = await db()
    .from('bot_messages')
    .select('id', { count: 'exact', head: true })
    .eq('direction', 'in')
    .is('handled_at', null)

  const byStatus = products.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {})
  const fams = products.reduce<Record<string, number>>((a, r) => {
    const f = familyOf(r) ?? 'sem família'
    a[f] = (a[f] ?? 0) + 1
    return a
  }, {})

  const out: string[] = []
  out.push('<b>☀️ Bom dia! Resumo da loja</b>')
  out.push('')
  if (products.length) {
    const st = Object.entries(byStatus).map(([k, v]) => `${v} ${STATUS[k] ?? k}`).join(' · ')
    out.push(`<b>📦 Feito desde ontem: ${products.length} produto${products.length > 1 ? 's' : ''}</b> (${st})`)
    if (Object.keys(fams).length > 1) out.push(`<i>${Object.entries(fams).map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}</i>`)
    out.push(...products.map(productLine))
  } else {
    out.push('<b>📦 Nenhum produto novo desde ontem.</b>')
  }
  out.push('')
  out.push(
    `<b>💰 Vendas</b> desde ontem: ${sDay.count} (${money(sDay.amount)}) · 7 dias: ${sWeek.count} (${money(sWeek.amount)})` +
      (newSales.length ? ` · dos produtos novos: ${newSales.length}` : ' · dos produtos novos: 0'),
  )
  if (cuts) out.push(`<b>🧹 Limpeza</b> renovação desligada em ${cuts} anúncio${cuts > 1 ? 's' : ''}`)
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
  const { data } = await db()
    .from('listings')
    .select('short_name,title,family,niche,price,status,expectation,rationale,etsy_listing_id,etsy_error')
    .order('created_at', { ascending: false })
    .limit(12)
  const rows = (data ?? []) as Row[]
  return rows.length ? `<b>📦 Últimos produtos</b>\n${rows.map(productLine).join('\n')}` : 'Ainda não há produtos.'
}

async function salesReport() {
  const now = new Date()
  const [week, mine] = await Promise.all([salesBetween(new Date(now.getTime() - 7 * day), now), motorListingIds()])
  const per = new Map<number, number>()
  for (const r of week.rows) per.set(Number(r.listing_id), (per.get(Number(r.listing_id)) ?? 0) + (r.quantity ?? 1))
  const top = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const { data: inv } = await db().from('inventory').select('listing_id,title').in('listing_id', top.map(([id]) => id))
  const name = new Map((inv ?? []).map((r) => [Number(r.listing_id), r.title as string]))
  const lines = top.map(([id, n]) => `• ${n}× ${esc((name.get(id) ?? String(id)).slice(0, 70))}${mine.has(id) ? ' 🆕' : ''}`)
  return [
    `<b>💰 Últimos 7 dias:</b> ${week.count} vendas · ${money(week.amount)}`,
    `Dos produtos novos (motor): ${week.rows.filter((r) => mine.has(Number(r.listing_id))).length}`,
    lines.length ? `\n<b>Mais vendidos</b>\n${lines.join('\n')}` : '',
  ].join('\n')
}

const HELP = [
  '<b>Gestor da loja</b>',
  'Todas as manhãs mando-te o resumo: o que foi feito, a expectativa de cada produto e o que estou a pensar.',
  '',
  '/resumo: resumo agora (últimas 24 h)',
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
  if (cmd === '/resumo') return tgSend((await buildDigest({ since: new Date(Date.now() - day) })).text, chatId)
  if (cmd === '/produtos') return tgSend(await recentProducts(), chatId)
  if (cmd === '/vendas') return tgSend(await salesReport(), chatId)
  if (cmd === '/ajuda' || cmd === '/help') return tgSend(HELP, chatId)

  await db().from('bot_messages').insert({ direction: 'in', text })
  return tgSend('📝 Anotado. O gestor lê isto no próximo lote e responde no resumo da manhã.', chatId)
}
