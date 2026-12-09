import { createHash, randomBytes } from 'node:crypto'
import { env } from './env'
import { db, getSetting, setSetting, FILES_BUCKET, type Product } from './db'

/**
 * Integração Etsy (Open API v3) — cria apenas RASCUNHOS.
 * A publicação é sempre feita por ti no Etsy: a política deles proíbe anúncios
 * criados por bots sem envolvimento humano.
 */

const API = 'https://api.etsy.com/v3'
const SCOPES = 'listings_r listings_w shops_r'

type Tokens = { access_token: string; refresh_token: string; expires_at: number; user_id: string; shop_id?: number }

const apiKeyHeader = () => {
  const secret = env.etsySharedSecret()
  return secret ? `${env.etsyApiKey()}:${secret}` : env.etsyApiKey()
}

export const redirectUri = () => `${env.siteUrl()}/api/etsy/callback`

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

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
  const shops = await etsyFetch(`/application/users/${tokens.user_id}/shops`)
  const shopId = (shops as { shop_id?: number }).shop_id ?? (shops as { results?: { shop_id: number }[] }).results?.[0]?.shop_id
  if (!shopId) throw new Error('Não encontrei nenhuma loja Etsy nesta conta')
  await setSetting('etsy_tokens', { ...tokens, shop_id: shopId })
  return shopId
}

async function accessToken(): Promise<Tokens> {
  const tokens = await getSetting<Tokens>('etsy_tokens')
  if (!tokens) throw new Error('Etsy não está ligado — abre /api/etsy/connect')
  if (Date.now() < tokens.expires_at) return tokens
  const fresh = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
  const merged = { ...tokens, ...fresh }
  await setSetting('etsy_tokens', merged)
  return merged
}

async function etsyFetch(path: string, init: RequestInit = {}) {
  const tokens = await accessToken()
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'x-api-key': apiKeyHeader(),
      Authorization: `Bearer ${tokens.access_token}`,
      ...(init.headers ?? {}),
    },
  })
  if (!res.ok) throw new Error(`Etsy ${init.method ?? 'GET'} ${path} → ${res.status}: ${await res.text()}`)
  return res.json()
}

export async function etsyStatus() {
  const tokens = await getSetting<Tokens>('etsy_tokens')
  return tokens ? { connected: true, shop_id: tokens.shop_id ?? null } : { connected: false, shop_id: null }
}

const AI_NOTE: Record<string, string> = {
  en: '\n\nCreated with AI assistance and reviewed before listing. Digital download only — no physical item will be shipped.',
  pt: '\n\nCriado com assistência de IA e revisto antes de ser anunciado. Apenas download digital — não é enviado nenhum artigo físico.',
  es: '\n\nCreado con ayuda de IA y revisado antes de publicarse. Solo descarga digital: no se envía ningún artículo físico.',
}

/** Cria um rascunho no Etsy com o ficheiro e as imagens de pré-visualização. */
export async function createEtsyDraft(product: Product) {
  const tokens = await accessToken()
  if (!tokens.shop_id) throw new Error('shop_id em falta — volta a ligar o Etsy')
  if (!product.file_path) throw new Error('Produto sem ficheiro')

  const listing = (await etsyFetch(`/application/shops/${tokens.shop_id}/listings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      quantity: '999',
      title: product.title.slice(0, 140),
      description: product.description + (AI_NOTE[product.language] ?? AI_NOTE.en),
      price: (product.price_cents / 100).toFixed(2),
      who_made: 'i_did',
      when_made: 'made_to_order',
      taxonomy_id: String(env.etsyTaxonomyId()),
      type: 'download',
      is_supply: 'false',
      tags: product.tags.slice(0, 13).join(','),
    }),
  })) as { listing_id: number }

  // ficheiro digital
  const { data: file, error } = await db().storage.from(FILES_BUCKET).download(product.file_path)
  if (error || !file) throw error ?? new Error('Falha a ler o ficheiro')
  const fileForm = new FormData()
  fileForm.append('file', file, `${product.slug}.xlsx`)
  fileForm.append('name', `${product.slug}.xlsx`)
  await etsyFetch(`/application/shops/${tokens.shop_id}/listings/${listing.listing_id}/files`, { method: 'POST', body: fileForm })

  // imagens: pré-visualizações reais geradas a partir do conteúdo do ficheiro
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
