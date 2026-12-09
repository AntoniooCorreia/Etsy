import { db } from './db'

export type ListingStatus = 'ready' | 'sending' | 'draft' | 'active' | 'failed' | 'archived'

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

export const driveThumb = (id: string, w = 900) => `https://drive.google.com/thumbnail?id=${id}&sz=w${w}`
export const driveDownload = (id: string) => `https://drive.google.com/uc?export=download&id=${id}`
export const sheetsCopy = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/copy`
export const driveFolder = (id: string) => `https://drive.google.com/drive/folders/${id}`

/** Descarrega um ficheiro partilhado ("qualquer pessoa com o link"). */
export async function fetchDriveFile(id: string): Promise<{ bytes: ArrayBuffer; type: string }> {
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
