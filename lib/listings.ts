import { FILES_BUCKET, db } from './db'

export type ListingStatus = 'ready' | 'sending' | 'draft' | 'publish' | 'active' | 'failed' | 'archived'

export type Listing = {
  id: string
  slug: string
  short_name: string | null
  title: string
  description: string
  tags: string[]
  price: number
  niche: string | null
  problem: string | null
  taxonomy_id: number | null
  image_drive_ids: string[]
  xlsx_drive_id: string | null
  sheets_drive_id: string | null
  delivery_drive_id: string | null
  format: string | null
  deliverables: { label: string; sub?: string; button: string; url?: string; drive_id?: string; file?: string; bytes?: number }[]
  steps: string[] | null
  drive_folder_id: string | null
  status: ListingStatus
  etsy_listing_id: number | null
  etsy_error: string | null
  created_at: string
  sent_at: string | null
  updated_at: string
}

export const STATUS_LABEL: Record<ListingStatus, string> = {
  ready: 'Pronto a enviar',
  sending: 'A enviar…',
  draft: 'Rascunho no Etsy',
  publish: 'A publicar…',
  active: 'Publicado',
  failed: 'Falhou',
  archived: 'Arquivado',
}

export async function listListings(status?: ListingStatus) {
  let q = db().from('listings').select('*').order('created_at', { ascending: false }).limit(200)
  if (status) q = q.eq('status', status)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as Listing[]
}

/** Colunas para as listas do painel (sem descrição nem entregas: muito mais leve). */
const LIST_COLS = 'id,slug,short_name,title,price,niche,taxonomy_id,status,image_drive_ids,etsy_listing_id,created_at,sent_at,updated_at'
export type ListingSummary = Pick<Listing, 'id' | 'slug' | 'short_name' | 'title' | 'price' | 'niche' | 'taxonomy_id' | 'status' | 'image_drive_ids' | 'etsy_listing_id' | 'created_at' | 'sent_at' | 'updated_at'>

export async function listListingSummaries() {
  const { data, error } = await db().from('listings').select(LIST_COLS).order('created_at', { ascending: false }).limit(300)
  if (error) throw error
  return (data ?? []) as unknown as ListingSummary[]
}

/**
 * Validação da categoria (tabela shop.product_log, regras de 17/12/2026):
 * true = escolhida e validada antes de publicar; false = não bate; null = não validada (anúncios antigos).
 */
export async function categoryChecks(ids?: string[]) {
  let q = db().from('product_log').select('listing_id,category_ok')
  if (ids) q = q.in('listing_id', ids)
  const { data, error } = await q
  if (error) return new Map<string, boolean | null>()
  return new Map((data ?? []).map((r: { listing_id: string; category_ok: boolean | null }) => [r.listing_id, r.category_ok]))
}

const WAS_PUBLISHED = new Set<string>(['active', 'inactive', 'sold_out', 'expired', 'archived'])
/** Um anúncio por enviar ou em rascunho tem no registo a data prevista, não a de publicação. */
export const wasPublished = (status: string) => WAS_PUBLISHED.has(status)

/** Dias de calendário entre duas datas AAAA-MM-DD (a mesma conta da vista shop.product_log_v). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

/** Data de publicação por anúncio (shop.product_log): a mesma em Anúncios, Visão geral, Programação e Custos. */
export async function publishedDates() {
  const { data, error } = await db().from('product_log').select('listing_id,published_on')
  if (error) {
    console.error('publishedDates', error.message)
    return new Map<string, string>()
  }
  return new Map((data ?? []).map((r: { listing_id: string; published_on: string }) => [r.listing_id, r.published_on]))
}

export async function countByStatus(status: ListingStatus) {
  const { count } = await db().from('listings').select('id', { count: 'exact', head: true }).eq('status', status)
  return count ?? 0
}

export async function getListing(id: string) {
  const { data, error } = await db().from('listings').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return (data as Listing | null) ?? null
}

export async function updateListing(id: string, patch: Partial<Listing>) {
  const { error } = await db()
    .from('listings')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

/* ---------- Google Drive (ficheiros partilhados por link, só leitura) ---------- */

/**
 * Ficheiros feitos pelo próprio servidor (modo "Gemini assume produção") ficam no storage privado do projeto:
 * a referência é "storage:<caminho>" no mesmo sítio onde os outros anúncios têm o id do Drive.
 */
const STORED = 'storage:'
export const storedRef = (path: string) => `${STORED}${path}`
export const storedPath = (id: string | undefined | null) => (id?.startsWith(STORED) ? id.slice(STORED.length) : null)
const storedUrl = (path: string) => `/api/admin/gemini/ficheiro?c=${encodeURIComponent(path)}`

export const driveThumb = (id: string, w = 900) => storedPath(id) !== null ? storedUrl(storedPath(id)!) : `https://drive.google.com/thumbnail?id=${id}&sz=w${w}`
export const driveDownload = (id: string) => storedPath(id) !== null ? storedUrl(storedPath(id)!) : `https://drive.google.com/uc?export=download&id=${id}`
export const sheetsCopy = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/copy`
export const driveFolder = (id: string) => `https://drive.google.com/drive/folders/${id}`

/** Descarrega um ficheiro do storage do projeto, ou um do Drive partilhado com "qualquer pessoa com o link". */
export async function fetchDriveFile(id: string): Promise<{ bytes: ArrayBuffer; type: string }> {
  const path = storedPath(id)
  if (path !== null) {
    const { data, error } = await db().storage.from(FILES_BUCKET).download(path)
    if (error || !data) throw new Error(`Storage ${path}: ${error?.message ?? 'não encontrado'}`)
    return { bytes: await data.arrayBuffer(), type: data.type }
  }
  const res = await fetch(driveDownload(id), { redirect: 'follow', cache: 'no-store' })
  if (!res.ok) throw new Error(`Drive ${id}: HTTP ${res.status}`)
  const type = res.headers.get('content-type') ?? 'application/octet-stream'
  if (type.includes('text/html')) {
    throw new Error(`Drive ${id} devolveu uma página em vez do ficheiro — confirma que está partilhado com "qualquer pessoa com o link"`)
  }
  return { bytes: await res.arrayBuffer(), type }
}

/** Nome curto para mostrar (painel e PDF de entrega). */
export const displayName = (l: Pick<Listing, 'short_name' | 'title'>) => l.short_name || l.title.split(',')[0].trim()


/** Ficheiros que vão diretos para o Etsy (sem PDF de links): só quando todas as entregas estão no storage. */
export function directFiles(l: Pick<Listing, 'deliverables'>): { path: string; name: string }[] {
  const paths = (l.deliverables ?? []).map((d) => storedPath(d.drive_id))
  return paths.length && paths.every((p) => p !== null) ? paths.map((p) => ({ path: p!, name: p!.split('/').pop()! })) : []
}

/** Entregas do PDF: as do anúncio (qualquer formato) ou, nos antigos, Google Sheets + Excel. */
export function deliveryOf(l: Listing) {
  if (l.deliverables?.length) {
    return {
      format: l.format ?? undefined,
      steps: l.steps ?? undefined,
      items: l.deliverables
        .map((d) => ({ label: d.label, sub: d.sub, button: d.button, url: d.url ?? (d.drive_id ? driveDownload(d.drive_id) : '') }))
        .filter((d) => d.url),
    }
  }
  if (l.sheets_drive_id && l.xlsx_drive_id) {
    return {
      format: l.format ?? 'Excel & Google Sheets',
      steps: l.steps ?? [
        'Click your link above and make a copy (Google Sheets) or download the file (Excel).',
        "Open the 'Start Here' tab and follow the steps.",
        'Delete the example rows and add your own data.',
      ],
      items: [
        { label: 'Open in Google Sheets', sub: 'Click to make your own private copy', button: 'Make my copy', url: sheetsCopy(l.sheets_drive_id) },
        { label: 'Download for Excel', sub: 'Download the .xlsx file', button: 'Download XLSX', url: driveDownload(l.xlsx_drive_id) },
      ],
    }
  }
  return null
}
