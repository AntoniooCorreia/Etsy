import { getSetting, setSetting } from './db'
import { etsyFetch, etsyShopId } from './etsy'
import { fetchDriveFile, type Listing } from './listings'

/**
 * Troca o PDF de links de um rascunho pelos ficheiros do produto (ZIP, 3MF, PDF), entregues pelo próprio Etsy.
 *
 * Só para anúncios em que todas as entregas trazem `file` (nome) e `bytes` (tamanho). Só mexe em ficheiros:
 * não publica nem toca no texto, preço, imagens, IA ou renovação. Pode repetir-se: o que já lá está não vai outra vez.
 */
export const DRAFT_FILES_LOG = 'draft_files_log'
export type EtsyFile = { id: number; name: string; bytes: number }
export type DraftFilesLog = Record<string, { at: string; files: EtsyFile[] }>

const MAX_FILES = 5
const MAX_BYTES = 20 * 1024 * 1024

export type BuyerFile = { drive_id: string; name: string; bytes: number }

/** Os ficheiros do comprador, ou [] se este anúncio não se entrega assim. */
export function buyerFiles(l: Pick<Listing, 'deliverables'>): BuyerFile[] {
  const all = l.deliverables ?? []
  if (!all.length || !all.every((d) => d.drive_id && d.file && d.bytes)) return []
  return all.map((d) => ({ drive_id: d.drive_id!, name: d.file!, bytes: d.bytes! }))
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export async function replaceDraftFiles(l: Listing): Promise<EtsyFile[]> {
  const wanted = buyerFiles(l)
  if (!l.etsy_listing_id || !wanted.length) throw new Error('Este anúncio não tem ficheiros próprios para anexar.')
  if (wanted.length > MAX_FILES) throw new Error(`O Etsy aceita no máximo ${MAX_FILES} ficheiros; este anúncio tem ${wanted.length}.`)
  if (new Set(wanted.map((f) => f.bytes)).size !== wanted.length) throw new Error('Há dois ficheiros com o mesmo tamanho: não dá para os distinguir no Etsy.')

  const { state } = (await etsyFetch(`/application/listings/${l.etsy_listing_id}`)) as { state: string }
  if (state !== 'draft') throw new Error(`O anúncio está «${state}» no Etsy: só se trocam ficheiros em rascunhos.`)

  const path = `/application/shops/${await etsyShopId()}/listings/${l.etsy_listing_id}/files`
  const read = async (): Promise<EtsyFile[]> => {
    const json = (await etsyFetch(path)) as { results?: { listing_file_id: number; filename: string; size_bytes: number }[] }
    return (json.results ?? []).map((f) => ({ id: f.listing_file_id, name: f.filename, bytes: f.size_bytes }))
  }
  const isWanted = (f: EtsyFile) => wanted.some((w) => w.bytes === f.bytes)

  const before = await read()
  const extra = before.filter((f) => !isWanted(f))
  // só o PDF de links que o motor cria pode sair; qualquer outro ficheiro foi posto por alguém
  const unknown = extra.filter((f) => plain(f.name) !== plain(`${l.slug}-download.pdf`))
  if (unknown.length) throw new Error(`O rascunho tem ficheiros que não são deste processo (${unknown.map((f) => f.name).join(', ')}). Não mexi em nada.`)

  // tudo descarregado e conferido antes de mudar seja o que for no Etsy
  const missing = wanted.filter((w) => !before.some((f) => f.bytes === w.bytes))
  const ready: { name: string; blob: Blob }[] = []
  for (const w of missing) {
    const { bytes, type } = await fetchDriveFile(w.drive_id)
    if (bytes.byteLength !== w.bytes || bytes.byteLength > MAX_BYTES) throw new Error(`${w.name}: vieram ${bytes.byteLength} bytes do Drive, esperava ${w.bytes}. Não mexi em nada.`)
    ready.push({ name: w.name, blob: new Blob([bytes], { type }) })
  }
  const upload = async (f: { name: string; blob: Blob }) => {
    const form = new FormData()
    form.append('file', f.blob, f.name)
    form.append('name', f.name)
    await etsyFetch(path, { method: 'POST', body: form })
  }

  // o PDF só sai com os outros já no Etsy: apagar o último ficheiro transformava o anúncio num produto físico
  const room = MAX_FILES - before.length
  for (const f of ready.slice(0, room)) await upload(f)
  if (extra.length) {
    const now = await read()
    if (now.filter(isWanted).length < Math.min(wanted.length, MAX_FILES - extra.length)) {
      throw new Error('O Etsy ainda não mostra os ficheiros enviados. O PDF ficou no rascunho; tenta outra vez.')
    }
    for (const f of extra) await etsyFetch(`${path}/${f.id}`, { method: 'DELETE' })
  }
  for (const f of ready.slice(room)) await upload(f)

  const after = await read()
  await setSetting(DRAFT_FILES_LOG, { ...((await getSetting<DraftFilesLog>(DRAFT_FILES_LOG)) ?? {}), [String(l.etsy_listing_id)]: { at: new Date().toISOString(), files: after } })
  const ok = after.length === wanted.length && wanted.every((w) => after.some((f) => f.bytes === w.bytes))
  if (!ok) throw new Error(`O Etsy ficou com ${after.length} de ${wanted.length} ficheiros: ${after.map((f) => f.name).join(', ') || 'nenhum'}. Tenta outra vez.`)
  return after
}
