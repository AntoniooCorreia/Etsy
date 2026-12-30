import { createHash, randomBytes } from 'node:crypto'
import { env } from './env'
import { db, getSetting, setSetting, FILES_BUCKET, type Product } from './db'
import { buildDeliveryPdf } from './delivery-pdf'
import { deliveryOf, directFiles, displayName, fetchDriveFile, storedRef, updateListing, type Listing } from './listings'
import { fillCraftType, logCraftType } from './craft-type'
import { pickTaxonomyId } from './taxonomy'

/**
 * Integração Etsy (Open API v3).
 * O motor cria RASCUNHOS completos (texto, tags, imagens e ficheiro digital).
 * Publicar é sempre o último clique do dono da loja, no Etsy.
 */

const API = 'https://api.etsy.com/v3'
const SCOPES = 'listings_r listings_w shops_r transactions_r'

type Tokens = { access_token: string; refresh_token: string; expires_at: number; user_id: string; shop_id?: number; shop_name?: string }

const apiKeyHeader = () => {
  const secret = env.etsySharedSecret()
  return secret ? `${env.etsyApiKey()}:${secret}` : env.etsyApiKey()
}

export const redirectUri = () => `${env.siteUrl()}/api/etsy/callback`

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function etsyConfigured() {
  return !!process.env.ETSY_API_KEY
}

export function startOAuth() {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  const url = new URL('https://www.etsy.com/oauth/connect')
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', redirectUri())
  url.searchParams.set('scope', SCOPES)
  url.searchParams.set('client_id', env.etsyApiKey())
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return { url: url.toString(), verifier, state }
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(`${API}/public/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.etsyApiKey(), ...body }),
  })
  if (!res.ok) throw new Error(`Etsy OAuth ${res.status}: ${await res.text()}`)
  const json = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number }
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: Date.now() + (json.expires_in - 60) * 1000,
    user_id: json.access_token.split('.')[0],
  }
}

export async function finishOAuth(code: string, verifier: string) {
  const tokens: Tokens = await tokenRequest({
    grant_type: 'authorization_code',
    redirect_uri: redirectUri(),
    code,
    code_verifier: verifier,
  })
  await setSetting('etsy_tokens', tokens)
  const shops = (await etsyFetch(`/application/users/${tokens.user_id}/shops`)) as {
    shop_id?: number
    shop_name?: string
    results?: { shop_id: number; shop_name: string }[]
  }
  const shop = shops.shop_id ? shops : shops.results?.[0]
  if (!shop?.shop_id) throw new Error('Não encontrei nenhuma loja Etsy nesta conta')
  await setSetting('etsy_tokens', { ...tokens, shop_id: shop.shop_id, shop_name: shop.shop_name })
  return shop.shop_id
}

export async function disconnectEtsy() {
  await setSetting('etsy_tokens', null)
}

async function accessToken(): Promise<Tokens> {
  const tokens = await getSetting<Tokens>('etsy_tokens')
  if (!tokens) throw new Error('O Etsy não está ligado — liga a loja nas Definições.')
  if (Date.now() < tokens.expires_at) return tokens
  const fresh = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
  const merged = { ...tokens, ...fresh }
  await setSetting('etsy_tokens', merged)
  return merged
}

/** Erro do Etsy com o código HTTP e, num 429, os segundos que o Etsy pede para esperar. */
export class EtsyError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter: number | null) {
    super(message)
  }
}

/** Quota diária (janela móvel de 24 h) segundo a última resposta do Etsy a este servidor. */
export type EtsyQuota = { limit: number; remaining: number }
let quota: EtsyQuota | null = null
export const etsyQuota = () => quota

export async function etsyFetch(path: string, init: RequestInit = {}, auth = true) {
  const headers: Record<string, string> = { 'x-api-key': apiKeyHeader(), ...((init.headers as Record<string, string>) ?? {}) }
  if (auth) headers.Authorization = `Bearer ${(await accessToken()).access_token}`
  const res = await fetch(`${API}${path}`, { ...init, headers, cache: 'no-store' })
  const [limit, remaining] = [Number(res.headers.get('x-limit-per-day')), Number(res.headers.get('x-remaining-today') ?? NaN)]
  if (limit > 0 && Number.isFinite(remaining)) quota = { limit, remaining }
  if (!res.ok) {
    const wait = Number(res.headers.get('retry-after') ?? NaN)
    throw new EtsyError(`Etsy ${init.method ?? 'GET'} ${path} → ${res.status}: ${(await res.text()).slice(0, 400)}`, res.status, Number.isFinite(wait) ? wait : null)
  }
  if (res.status === 204) return null // apagar um ficheiro responde sem corpo
  return res.json()
}

/** shop_id da loja ligada (lança erro se não estiver ligada). */
export async function etsyShopId() {
  const t = await accessToken()
  if (!t.shop_id) throw new Error('Loja Etsy sem shop_id: liga a loja outra vez.')
  return t.shop_id
}

export async function etsyStatus() {
  if (!etsyConfigured()) return { configured: false, connected: false, shop_id: null as number | null, shop_name: null as string | null }
  const tokens = await getSetting<Tokens>('etsy_tokens')
  return {
    configured: true,
    connected: !!tokens,
    shop_id: tokens?.shop_id ?? null,
    shop_name: tokens?.shop_name ?? null,
  }
}

/* ---------- categorias ---------- */

type TaxNode = { id: number; name: string; children?: TaxNode[] }

export async function searchTaxonomy(query: string, limit = 60) {
  const json = (await etsyFetch('/application/seller-taxonomy/nodes', {}, false)) as { results: TaxNode[] }
  const flat: { id: number; path: string; leaf: boolean }[] = []
  const walk = (nodes: TaxNode[], trail: string[]) => {
    for (const n of nodes) {
      const path = [...trail, n.name]
      flat.push({ id: n.id, path: path.join(' › '), leaf: !n.children?.length })
      if (n.children?.length) walk(n.children, path)
    }
  }
  walk(json.results, [])
  const q = query.trim().toLowerCase()
  const list = q ? flat.filter((n) => n.path.toLowerCase().includes(q)) : flat
  return limit ? list.slice(0, limit) : list
}

/**
 * Pontua uma categoria do Etsy para folhas de cálculo / planners digitais.
 * Evita "Craft Supplies" (moldes e materiais físicos).
 */
function taxonomyScore(path: string) {
  if (/craft supplies/i.test(path)) return -1
  if (/advent|wall calendar|desk calendar|stickers?|journals?$/i.test(path)) return -1
  let score = 0
  if (/design & templates/i.test(path)) score += 6
  if (/paper & party supplies/i.test(path)) score += 2
  if (/planners?/i.test(path)) score += 3
  if (/templates?$/i.test(path)) score += 2
  if (/calendars? & planners?/i.test(path)) score += 1
  return score
}

/**
 * Categoria a usar: a escolhida nas Definições, ou — se não houver —
 * a melhor que o motor encontrar nas categorias do Etsy (fica guardada).
 */
export async function resolveTaxonomy() {
  const current = await defaultTaxonomy()
  if (current) return current
  const leaves = (await searchTaxonomy('', 0)).filter((n) => n.leaf)
  let best: { id: number; path: string; score: number } | null = null
  for (const n of leaves) {
    const score = taxonomyScore(n.path)
    if (score > 0 && (!best || score > best.score)) best = { id: n.id, path: n.path, score }
  }
  if (!best) return null
  const choice = { id: best.id, path: best.path, auto: true }
  await setSetting('etsy_taxonomy', choice)
  return choice
}

export async function defaultTaxonomy() {
  const saved = await getSetting<{ id: number; path: string }>('etsy_taxonomy')
  if (saved?.id) return saved
  const fromEnv = env.etsyTaxonomyId()
  return fromEnv ? { id: fromEnv, path: `ID ${fromEnv}` } : null
}

/* ---------- regras de texto do Etsy ---------- */

/** %, :, & e + só podem aparecer uma vez no título. */
export function etsyTitle(raw: string) {
  const seen = new Set<string>()
  const out = raw.replace(/[%:&+]/g, (ch) => {
    if (!seen.has(ch)) {
      seen.add(ch)
      return ch
    }
    return ch === '&' || ch === '+' ? 'and' : ''
  })
  return out.replace(/\s{2,}/g, ' ').trim().slice(0, 140)
}

export function etsyTags(tags: string[]) {
  const clean = tags
    .map((t) => t.replace(/[^\p{L}\p{N}\s\-'™©®]/gu, '').replace(/\s{2,}/g, ' ').trim().toLowerCase().slice(0, 20).trim())
    .filter(Boolean)
  return [...new Set(clean)].slice(0, 13)
}

/**
 * Descrição tal como vem da fila. Não acrescenta nada sobre IA:
 * o António declara o uso de IA ele próprio no Etsy (decisão de 12/12/2026).
 */
export function etsyDescription(raw: string) {
  return raw.trim()
}

/* ---------- criar o rascunho (transferência imediata) ---------- */

/**
 * O Etsy decide pelo when_made se um digital é "transferência imediata" ou "feito por encomenda":
 * 'made_to_order' = por encomenda (o comprador espera que lhe enviem o ficheiro), qualquer outra época = imediata.
 * O período atual tem o ano no nome ('2020_2026') e o Etsy muda-o quando o ano vira, em data que não anuncia:
 * tentamos o deste ano e, se for recusado, o do ano anterior.
 */
export function recentlyMade(now = new Date()) {
  const year = now.getUTCFullYear()
  return [`2020_${year}`, `2020_${year - 1}`]
}

async function createDraft(shop: number, body: URLSearchParams) {
  let refused: unknown
  for (const era of recentlyMade()) {
    body.set('when_made', era)
    try {
      return (await etsyFetch(`/application/shops/${shop}/listings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      })) as { listing_id: number }
    } catch (e) {
      // só um 400 garante que nada foi criado; noutro erro, repetir podia duplicar o rascunho
      if (!/ → 400:/.test((e as Error).message)) throw e
      refused ??= e
    }
  }
  throw refused
}

/* ---------- enviar um anúncio da fila ---------- */

async function count(path: string) {
  const json = (await etsyFetch(path)) as { count?: number; results?: unknown[] }
  return json.count ?? json.results?.length ?? 0
}

export async function sendListingToEtsy(listing: Listing) {
  const tokens = await accessToken()
  if (!tokens.shop_id) throw new Error('Falta a loja — volta a ligar o Etsy nas Definições.')
  if (!listing.image_drive_ids.length) throw new Error('Anúncio sem imagens.')
  if (!listing.delivery_drive_id && !deliveryOf(listing)?.items.length) {
    throw new Error('Anúncio sem entrega (precisa do PDF, de entregas ou dos links Sheets + xlsx).')
  }
  // categoria própria de cada produto (fila → regras por título → categoria por defeito)
  const taxonomyId = listing.taxonomy_id ?? pickTaxonomyId(listing) ?? (await resolveTaxonomy())?.id
  if (!taxonomyId) throw new Error('Não encontrei uma categoria adequada no Etsy — escolhe uma nas Definições.')

  await updateListing(listing.id, { status: 'sending', etsy_error: null, taxonomy_id: taxonomyId })
  try {
    const shop = tokens.shop_id
    let listingId = listing.etsy_listing_id

    if (!listingId) {
      const body = new URLSearchParams({
        quantity: '999',
        title: etsyTitle(listing.title),
        description: etsyDescription(listing.description),
        price: Number(listing.price).toFixed(2),
        who_made: 'i_did',
        taxonomy_id: String(taxonomyId),
        type: 'download',
        is_supply: 'false',
        should_auto_renew: 'true', // a API cria com renovação desligada; o gestor de limpeza decide depois
      })
      for (const t of etsyTags(listing.tags)) body.append('tags[]', t)
      const created = await createDraft(shop, body)
      listingId = created.listing_id
      await updateListing(listing.id, { etsy_listing_id: listingId })
      await markTaxonomyPushed(listingId, taxonomyId)
    }

    // logo a seguir a criar: quem abrir o rascunho no Etsy durante o envio já o vê preenchido. Se falhar, repete-se no fim
    const fill = () => fillCraftType(shop, listingId!, taxonomyId, listing)
    await fill().catch(() => null)

    // produtos do fallback: os próprios ficheiros, sem PDF de links (o Etsy aceita até 5 por anúncio)
    const direct = directFiles(listing).slice(0, 5)
    const sent = direct.length ? await count(`/application/shops/${shop}/listings/${listingId}/files`) : 0
    for (const f of direct.slice(sent)) {
      const { bytes, type } = await fetchDriveFile(storedRef(f.path))
      const form = new FormData()
      form.append('file', new Blob([bytes], { type }), f.name)
      form.append('name', f.name)
      await etsyFetch(`/application/shops/${shop}/listings/${listingId}/files`, { method: 'POST', body: form })
    }

    // ficheiro digital (PDF de entrega)
    if (!direct.length && (await count(`/application/shops/${shop}/listings/${listingId}/files`)) === 0) {
      const pdf = listing.delivery_drive_id
        ? (await fetchDriveFile(listing.delivery_drive_id)).bytes
        : await buildDeliveryPdf({ productName: displayName(listing), ...deliveryOf(listing)! })
      const form = new FormData()
      const name = `${listing.slug}-download.pdf`
      form.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), name)
      form.append('name', name)
      await etsyFetch(`/application/shops/${shop}/listings/${listingId}/files`, { method: 'POST', body: form })
    }

    // imagens, pela ordem (a 1.ª é a capa)
    const existing = await count(`/application/listings/${listingId}/images`)
    for (let i = existing; i < Math.min(listing.image_drive_ids.length, 10); i++) {
      const img = await fetchDriveFile(listing.image_drive_ids[i])
      const form = new FormData()
      form.append('image', new Blob([img.bytes], { type: img.type.startsWith('image/') ? img.type : 'image/jpeg' }), `image-${i + 1}.${img.type === 'image/png' ? 'png' : 'jpg'}`)
      form.append('rank', String(i + 1))
      await etsyFetch(`/application/shops/${shop}/listings/${listingId}/images`, { method: 'POST', body: form })
    }

    // atributos que o Etsy exige para publicar; uma falha aqui não estraga o rascunho, fica o aviso no painel
    const warning = await fill().then(
      async ({ missing, craftType }) => {
        if (craftType?.length) await logCraftType(listingId!, craftType).catch(() => null)
        return missing.length ? `Antes de publicar, preenche no Etsy: ${missing.join(', ')}.` : null
      },
      (e) => `Antes de publicar, confirma no Etsy o «Craft type» e os outros campos obrigatórios (${(e as Error).message})`,
    )

    await updateListing(listing.id, { status: 'draft', sent_at: new Date().toISOString(), etsy_error: warning })
    return listingId
  } catch (err) {
    await updateListing(listing.id, { status: 'failed', etsy_error: (err as Error).message })
    throw err
  }
}

/**
 * Publica um rascunho que o António aprovou (status 'publish').
 * Só corre para anúncios que ele aprovou um a um; nunca para rascunhos acabados de criar.
 */
export async function publishListing(listing: Listing) {
  if (!listing.etsy_listing_id) throw new Error('Anúncio sem rascunho no Etsy.')
  const shop = await etsyShopId()
  try {
    await etsyFetch(`/application/shops/${shop}/listings/${listing.etsy_listing_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ state: 'active' }),
    })
    await updateListing(listing.id, { status: 'active', etsy_error: null })
  } catch (err) {
    await updateListing(listing.id, { status: 'draft', etsy_error: `Publicar: ${(err as Error).message}` })
    throw err
  }
}

/** Lê o estado real no Etsy (rascunho / ativo / removido). */
export async function syncListingState(listing: Listing) {
  if (!listing.etsy_listing_id) return listing.status
  const json = (await etsyFetch(`/application/listings/${listing.etsy_listing_id}`)) as { state: string }
  const status = json.state === 'active' ? 'active' : json.state === 'draft' ? 'draft' : 'archived'
  if (status !== listing.status) await updateListing(listing.id, { status, ...(status === 'active' ? { etsy_error: null } : {}) })
  return status
}

/* ---------- corrigir a categoria de anúncios já criados ---------- */

type Pushed = Record<string, number>

async function markTaxonomyPushed(etsyListingId: number, taxonomyId: number) {
  const pushed = (await getSetting<Pushed>('taxonomy_pushed')) ?? {}
  pushed[String(etsyListingId)] = taxonomyId
  await setSetting('taxonomy_pushed', pushed)
}

/**
 * Leva para o Etsy a categoria guardada na fila (listings.taxonomy_id).
 * Só mexe em anúncios que ainda estão na categoria por defeito do motor:
 * se o António já mudou a categoria à mão no Etsy, fica a dele.
 * Cada anúncio é tratado uma vez (fica registado em settings.taxonomy_pushed).
 */
export async function syncTaxonomies(listings: Listing[], max = 25) {
  const pushed = (await getSetting<Pushed>('taxonomy_pushed')) ?? {}
  const fallback = (await defaultTaxonomy())?.id ?? null
  const shop = await etsyShopId()
  const out = { changed: 0, kept: 0, failed: [] as { slug: string; error: string }[] }
  const todo = listings.filter(
    (l) => l.etsy_listing_id && l.taxonomy_id && (l.status === 'active' || l.status === 'draft') && pushed[String(l.etsy_listing_id)] !== l.taxonomy_id,
  )
  for (const l of todo.slice(0, max)) {
    const id = l.etsy_listing_id!
    try {
      const live = (await etsyFetch(`/application/listings/${id}`)) as { taxonomy_id: number }
      if (live.taxonomy_id !== l.taxonomy_id && (fallback === null || live.taxonomy_id === fallback)) {
        await etsyFetch(`/application/shops/${shop}/listings/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ taxonomy_id: String(l.taxonomy_id) }),
        })
        out.changed++
      } else {
        out.kept++
      }
      pushed[String(id)] = l.taxonomy_id!
    } catch (e) {
      out.failed.push({ slug: l.slug, error: (e as Error).message })
    }
  }
  await setSetting('taxonomy_pushed', pushed)
  return out
}

export const etsyEditUrl = (listingId: number) => `https://www.etsy.com/your/shops/me/listing-editor/edit/${listingId}`

/* ---------- plano B: produtos gerados pelo próprio motor ---------- */

export async function createEtsyDraft(product: Product) {
  const tokens = await accessToken()
  if (!tokens.shop_id) throw new Error('shop_id em falta — volta a ligar o Etsy')
  if (!product.file_path) throw new Error('Produto sem ficheiro')
  const taxonomyId = (await resolveTaxonomy())?.id
  if (!taxonomyId) throw new Error('Não encontrei uma categoria adequada no Etsy — escolhe uma nas Definições.')

  const body = new URLSearchParams({
    quantity: '999',
    title: etsyTitle(product.title),
    description: etsyDescription(product.description),
    price: (product.price_cents / 100).toFixed(2),
    who_made: 'i_did',
    taxonomy_id: String(taxonomyId),
    type: 'download',
    is_supply: 'false',
    should_auto_renew: 'true',
  })
  for (const t of etsyTags(product.tags)) body.append('tags[]', t)
  const listing = await createDraft(tokens.shop_id, body)

  const { data: file, error } = await db().storage.from(FILES_BUCKET).download(product.file_path)
  if (error || !file) throw error ?? new Error('Falha a ler o ficheiro')
  const fileForm = new FormData()
  fileForm.append('file', file, `${product.slug}.xlsx`)
  fileForm.append('name', `${product.slug}.xlsx`)
  await etsyFetch(`/application/shops/${tokens.shop_id}/listings/${listing.listing_id}/files`, { method: 'POST', body: fileForm })

  const sheets = ['dashboard', ...product.spec.workbook.sheets.map((_, i) => String(i))].slice(0, 5)
  for (let i = 0; i < sheets.length; i++) {
    const img = await fetch(`${env.siteUrl()}/api/preview/${product.slug}/${sheets[i]}`)
    if (!img.ok) continue
    const form = new FormData()
    form.append('image', new Blob([await img.arrayBuffer()], { type: 'image/png' }), `preview-${i + 1}.png`)
    form.append('rank', String(i + 1))
    await etsyFetch(`/application/shops/${tokens.shop_id}/listings/${listing.listing_id}/images`, { method: 'POST', body: form })
  }

  await db().from('etsy_listings').upsert({
    product_id: product.id,
    listing_id: listing.listing_id,
    state: 'draft',
    synced_at: new Date().toISOString(),
  })
  return listing.listing_id
}
