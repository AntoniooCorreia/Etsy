'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { setSetting } from '@/lib/db'
import { disconnectEtsy, sendListingToEtsy, syncListingState } from '@/lib/etsy'
import { displayName, getListing, listListings, updateListing } from '@/lib/listings'
import { currentAdmin } from '@/lib/session'

async function guard() {
  if (!(await currentAdmin())) redirect('/login')
}

function go(path: string, msg: string, kind: 'ok' | 'error' = 'ok'): never {
  const sep = path.includes('?') ? '&' : '?'
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`)
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function sendOne(formData: FormData) {
  await guard()
  const id = String(formData.get('id'))
  const listing = await getListing(id)
  if (!listing) go('/admin/anuncios', 'Anúncio não encontrado.', 'error')
  try {
    await sendListingToEtsy(listing)
  } catch (e) {
    go(`/admin/anuncios/${id}`, `Não foi possível enviar: ${errText(e)}`, 'error')
  }
  revalidatePath('/admin', 'layout')
  go(`/admin/anuncios/${id}`, 'Rascunho criado no Etsy. Revê e publica lá.')
}

export async function sendAllReady() {
  await guard()
  const ready = await listListings('ready')
  let ok = 0
  const failed: string[] = []
  for (const l of ready) {
    try {
      await sendListingToEtsy(l)
      ok++
    } catch {
      failed.push(displayName(l))
    }
  }
  // acerta a categoria dos rascunhos que já estão no Etsy
  for (const d of await listListings('draft')) {
    try {
      await syncListingState(d)
    } catch {
      /* segue */
    }
  }
  revalidatePath('/admin', 'layout')
  if (!ready.length) go('/admin/anuncios', 'Não há anúncios prontos a enviar.')
  if (failed.length) go('/admin/anuncios', `${ok} enviados, ${failed.length} falharam: ${failed.join('; ')}`, 'error')
  go('/admin/anuncios?estado=draft', `${ok} rascunhos criados no Etsy.`)
}

export async function syncOne(formData: FormData) {
  await guard()
  const id = String(formData.get('id'))
  const listing = await getListing(id)
  if (!listing) go('/admin/anuncios', 'Anúncio não encontrado.', 'error')
  try {
    await syncListingState(listing)
  } catch (e) {
    go(`/admin/anuncios/${id}`, errText(e), 'error')
  }
  revalidatePath('/admin', 'layout')
  go(`/admin/anuncios/${id}`, 'Estado atualizado a partir do Etsy.')
}

export async function syncAll() {
  await guard()
  const rows = (await listListings()).filter((l) => l.etsy_listing_id && (l.status === 'draft' || l.status === 'active'))
  for (const l of rows) {
    try {
      await syncListingState(l)
    } catch {
      /* segue para o próximo */
    }
  }
  revalidatePath('/admin', 'layout')
  go('/admin/anuncios', `Estado de ${rows.length} anúncios atualizado.`)
}

export async function setStatus(formData: FormData) {
  await guard()
  const id = String(formData.get('id'))
  const status = String(formData.get('status'))
  if (status !== 'archived' && status !== 'ready') go(`/admin/anuncios/${id}`, 'Estado inválido.', 'error')
  await updateListing(id, { status, ...(status === 'ready' ? { etsy_error: null } : {}) })
  revalidatePath('/admin', 'layout')
  go(`/admin/anuncios/${id}`, status === 'archived' ? 'Anúncio arquivado.' : 'Anúncio de volta à fila.')
}

export async function chooseTaxonomy(formData: FormData) {
  await guard()
  const id = Number(formData.get('id'))
  const path = String(formData.get('path') ?? '')
  if (!id) go('/admin/definicoes', 'Categoria inválida.', 'error')
  await setSetting('etsy_taxonomy', { id, path })
  for (const d of await listListings('draft')) {
    try {
      await syncListingState(d)
    } catch {
      /* segue */
    }
  }
  go('/admin/definicoes', `Categoria escolhida: ${path} (rascunhos atualizados)`)
}

export async function disconnect() {
  await guard()
  await disconnectEtsy()
  go('/admin/definicoes', 'Loja Etsy desligada.')
}
