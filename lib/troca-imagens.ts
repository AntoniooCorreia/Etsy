import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getSetting, setSetting } from './db'
import { etsyFetch, etsyShopId } from './etsy'
import { agentFromRequest, roomSettings, type RoomSettings } from './team'

/**
 * Trocar imagens de anúncios já publicados.
 * Só os anúncios desta lista, e só com os ficheiros de assets/anuncios/<id>: juntar um anúncio aqui exige a aprovação do Muse.
 * Só chama os endereços de imagens do Etsy: preço, título, tags, descrição, ficheiros e renovação nunca são enviados.
 */
export type Swap = {
  /** Quantas imagens novas há (01.jpg, 02.jpg, …), postas nas posições 1, 2, … */
  images: number
  /** Quantas imagens o anúncio tinha quando a troca foi aprovada. Se for outro número, alguém mexeu e a troca para. */
  before: number
}

/** Aprovadas pelo Muse na revisão das 07:30 de 24/12/2026. */
export const SWAPS: Record<number, Swap> = {
  4636456162: { images: 1, before: 5 }, // Cleaning Quote: só a capa
  4646843842: { images: 10, before: 7 }, // Destination Wedding: conjunto completo
}

export type LiveImage = { id: number; rank: number; width: number | null; height: number | null; url: string }
/** O que não pode mudar com a troca. */
export type LiveListing = { state: string; title: string; description: string; price: string; tags: string[]; quantity: number; taxonomy_id: number | null; auto_renew: boolean }
export type SwapRecord = { state: 'a_meio' | 'feito' | 'desfeito'; by: string; at: string; before: LiveImage[] }

export type SwapDeps = {
  settings: () => Promise<RoomSettings>
  listing: (id: number) => Promise<LiveListing>
  images: (id: number) => Promise<LiveImage[]>
  file: (id: number, n: number) => Promise<Uint8Array>
  /** Põe uma imagem na posição, por cima da que lá estiver. */
  put: (id: number, rank: number, image: Uint8Array | number) => Promise<void>
  remove: (id: number, imageId: number) => Promise<void>
  record: (id: number) => Promise<SwapRecord | null>
  saveRecord: (id: number, r: SwapRecord) => Promise<void>
  now: () => Date
}

const recordKey = (id: number) => `image_swap_${id}`

const etsyDeps: SwapDeps = {
  settings: () => roomSettings(),
  listing: async (id) => {
    const l = (await etsyFetch(`/application/listings/${id}`)) as {
      state: string; title: string; description: string; price: { amount: number; divisor: number; currency_code: string }
      tags: string[]; quantity: number; taxonomy_id: number | null; should_auto_renew: boolean
    }
    return {
      state: l.state, title: l.title, description: l.description, price: `${(l.price.amount / l.price.divisor).toFixed(2)} ${l.price.currency_code}`,
      tags: l.tags, quantity: l.quantity, taxonomy_id: l.taxonomy_id, auto_renew: l.should_auto_renew,
    }
  },
  images: async (id) => {
    const json = (await etsyFetch(`/application/listings/${id}/images`)) as {
      results: { listing_image_id: number; rank: number; full_width: number | null; full_height: number | null; url_fullxfull: string }[]
    }
    return json.results
      .map((i) => ({ id: i.listing_image_id, rank: i.rank, width: i.full_width, height: i.full_height, url: i.url_fullxfull }))
      .sort((a, b) => a.rank - b.rank)
  },
  file: (id, n) => readFile(join(process.cwd(), 'assets', 'anuncios', String(id), `${String(n).padStart(2, '0')}.jpg`)),
  put: async (id, rank, image) => {
    const form = new FormData()
    if (typeof image === 'number') form.append('listing_image_id', String(image))
    else form.append('image', new Blob([image as BlobPart], { type: 'image/jpeg' }), `image-${rank}.jpg`)
    form.append('rank', String(rank))
    form.append('overwrite', 'true')
    await etsyFetch(`/application/shops/${await etsyShopId()}/listings/${id}/images`, { method: 'POST', body: form })
  },
  remove: async (id, imageId) => {
    await etsyDelete(`/application/shops/${await etsyShopId()}/listings/${id}/images/${imageId}`)
  },
  record: (id) => getSetting<SwapRecord>(recordKey(id)),
  saveRecord: (id, r) => setSetting(recordKey(id), r),
  now: () => new Date(),
}

/** O Etsy responde 204 sem corpo a um DELETE, e o etsyFetch lê sempre JSON. */
async function etsyDelete(path: string) {
  try {
    await etsyFetch(path, { method: 'DELETE' })
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
  }
}

const changed = (a: LiveListing, b: LiveListing) =>
  (Object.keys(a) as (keyof LiveListing)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))

const fail = (status: number, error: string, extra: object = {}) => Response.json({ error, ...extra }, { status })
const parseId = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && /^\d{6,15}$/.test(v)) ? Number(v) : null)

/** GET ?anuncio=<id>: como o anúncio está agora no Etsy, sem mudar nada. */
export async function handleSwapGet(req: Request, deps: SwapDeps = etsyDeps): Promise<Response> {
  if (!agentFromRequest(req)) return fail(401, 'Token em falta ou inválido.')
  const id = parseId(new URL(req.url).searchParams.get('anuncio'))
  if (!id || !SWAPS[id]) return fail(404, 'Esse anúncio não tem uma troca de imagens aprovada.')
  try {
    const [anuncio, imagens, registo] = await Promise.all([deps.listing(id), deps.images(id), deps.record(id)])
    return Response.json({ anuncio, imagens, registo })
  } catch (e) {
    console.error('troca de imagens: leitura falhou', e)
    return fail(502, (e as Error).message)
  }
}

/** POST {"anuncio": id, "acao": "trocar" | "desfazer"} */
export async function handleSwapPost(req: Request, deps: SwapDeps = etsyDeps): Promise<Response> {
  const agent = agentFromRequest(req)
  if (!agent) return fail(401, 'Token em falta ou inválido.')
  if (agent === 'gemini') return fail(403, 'Só o Claude ou o Muse trocam imagens.')
  const body = (await req.json().catch(() => null)) as { anuncio?: unknown; acao?: unknown } | null
  const id = parseId(body?.anuncio)
  const swap = id ? SWAPS[id] : undefined
  if (!id || !swap) return fail(404, 'Esse anúncio não tem uma troca de imagens aprovada.')
  if (body?.acao !== 'trocar' && body?.acao !== 'desfazer') return fail(400, 'acao tem de ser "trocar" ou "desfazer".')
  if ((await deps.settings()).paused) return fail(409, 'A Sala está em pausa.')

  try {
    const [listing, images, record] = await Promise.all([deps.listing(id), deps.images(id), deps.record(id)])
    if (listing.state !== 'active') return fail(409, `O anúncio está "${listing.state}" no Etsy, não está ativo.`)
    const stamp = { by: agent, at: deps.now().toISOString() }
    // numa troca que ficou a meio, "antes" continua a ser o que havia antes de começar
    const before = record && record.state !== 'desfeito' ? record.before : images

    if (body.acao === 'trocar') {
      if (record?.state === 'feito') return fail(409, 'As imagens deste anúncio já foram trocadas.', { registo: record })
      if (record?.state !== 'a_meio' && images.length !== swap.before) {
        return fail(409, `O anúncio tem ${images.length} imagens e esperava ${swap.before}: alguém mexeu desde a aprovação.`)
      }
      // lê tudo antes de mexer: se faltar um ficheiro, o anúncio fica como estava
      const files = await Promise.all(Array.from({ length: swap.images }, (_, i) => deps.file(id, i + 1)))
      await deps.saveRecord(id, { state: 'a_meio', ...stamp, before })
      for (let i = 0; i < files.length; i++) await deps.put(id, i + 1, files[i])
    } else {
      if (!record || record.state === 'desfeito') return fail(409, 'Não há nenhuma troca para desfazer.')
      await deps.saveRecord(id, { state: 'a_meio', ...stamp, before })
      for (const old of before) if (!images.some((i) => i.id === old.id && i.rank === old.rank)) await deps.put(id, old.rank, old.id)
      const keep = new Set(before.map((i) => i.id))
      for (const extra of (await deps.images(id)).filter((i) => !keep.has(i.id))) await deps.remove(id, extra.id)
    }

    const [after, imagesAfter] = await Promise.all([deps.listing(id), deps.images(id)])
    const expected = body.acao === 'trocar' ? Math.max(before.length, swap.images) : before.length
    const problemas = [
      ...changed(listing, after).map((k) => `mudou: ${k}`),
      ...(imagesAfter.length === expected ? [] : [`ficou com ${imagesAfter.length} imagens, esperava ${expected}`]),
      ...(body.acao === 'trocar'
        ? before.filter((o) => o.rank > swap.images && !imagesAfter.some((i) => i.id === o.id && i.rank === o.rank)).map((o) => `a imagem ${o.rank} mudou`)
        : []),
    ]
    if (!problemas.length) await deps.saveRecord(id, { state: body.acao === 'trocar' ? 'feito' : 'desfeito', ...stamp, before })
    return Response.json({ ok: !problemas.length, problemas, anuncio: after, antes: before, depois: imagesAfter }, { status: problemas.length ? 500 : 200 })
  } catch (e) {
    console.error('troca de imagens falhou', e)
    return fail(502, (e as Error).message)
  }
}
