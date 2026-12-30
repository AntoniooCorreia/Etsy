'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { setSetting } from '@/lib/db'
import { disconnectEtsy, sendListingToEtsy, syncListingState } from '@/lib/etsy'
import { replaceDraftFiles } from '@/lib/draft-files'
import { displayName, getListing, listListings, updateListing } from '@/lib/listings'
import { runPruner } from '@/lib/pruner'
import { verifiedAdmin } from '@/lib/session'

async function guard() {
  if (!(await verifiedAdmin())) redirect('/login')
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
  await updateListing(id, { status: 'sending', etsy_error: null })
  // corre em segundo plano: a página volta logo e atualiza-se sozinha
  after(async () => {
    try {
      await sendListingToEtsy(listing)
    } catch {
      /* o erro fica gravado no anúncio */
    }
  })
  revalidatePath('/admin', 'layout')
  go(`/admin/anuncios/${id}`, 'A criar o rascunho no Etsy…')
}

export async function sendAllReady() {
  await guard()
  const ready = await listListings('ready')
  if (!ready.length) go('/admin/anuncios', 'Não há anúncios prontos a enviar.')
  for (const l of ready) await updateListing(l.id, { status: 'sending', etsy_error: null })
  after(async () => {
    for (const l of ready) {
      try {
        await sendListingToEtsy(l)
      } catch {
        /* o erro fica gravado no anúncio */
      }
    }
  })
  revalidatePath('/admin', 'layout')
  go('/admin/anuncios', `A enviar ${ready.length} para o Etsy em segundo plano…`)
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

export async function replaceFiles(formData: FormData) {
  await guard()
  const id = String(formData.get('id'))
  const listing = await getListing(id)
  if (!listing) go('/admin/anuncios', 'Anúncio não encontrado.', 'error')
  let msg = ''
  try {
    const files = await replaceDraftFiles(listing)
    msg = `${files.length} ficheiros no rascunho: ${files.map((f) => f.name).join(', ')}.`
  } catch (e) {
    go(`/admin/anuncios/${id}`, errText(e), 'error')
  }
  revalidatePath('/admin', 'layout')
  go(`/admin/anuncios/${id}`, msg)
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
  go('/admin/definicoes', `Categoria escolhida: ${path}`)
}

export async function disconnect() {
  await guard()
  await disconnectEtsy()
  go('/admin/definicoes', 'Loja Etsy desligada.')
}

/* ---------- Telegram ---------- */

export async function telegramConnect() {
  await guard()
  const { tgSetup } = await import('@/lib/telegram')
  let link = ''
  try {
    link = (await tgSetup()).link
  } catch (e) {
    go('/admin/definicoes', errText(e), 'error')
  }
  redirect(link)
}

export async function telegramTest() {
  await guard()
  const { buildDigest, tgSend } = await import('@/lib/telegram')
  try {
    await tgSend((await buildDigest()).text)
  } catch (e) {
    go('/admin/definicoes', errText(e), 'error')
  }
  go('/admin/definicoes', 'Resumo enviado para o Telegram.')
}

export async function telegramDisconnect() {
  await guard()
  const { tgDisconnect } = await import('@/lib/telegram')
  await tgDisconnect()
  go('/admin/definicoes', 'Telegram desligado.')
}

/** Lê agora do Etsy os anúncios, vendas e views para a Visão geral. Só leitura com a limpeza desligada. */
export async function syncNow() {
  await guard()
  after(async () => {
    try {
      await runPruner({ force: true })
    } catch {
      /* o estado fica gravado em pruner_state */
    }
  })
  revalidatePath('/admin')
  go('/admin', 'A ler o Etsy em segundo plano (1 a 3 minutos). Recarrega a página depois.')
}
