'use server'

import { redirect } from 'next/navigation'
import { db, type Product } from '@/lib/db'
import { runResearch, produceOne, setProductStatus } from '@/lib/pipeline'
import { createEtsyDraft } from '@/lib/etsy'

function back(msg: string): never {
  redirect(`/admin/motor?msg=${encodeURIComponent(msg)}`)
}

async function attempt(fn: () => Promise<string>) {
  let msg: string
  try {
    msg = await fn()
  } catch (err) {
    msg = `Erro: ${(err as Error).message}`
  }
  back(msg)
}

export async function researchNow() {
  await attempt(async () => {
    const n = await runResearch()
    return n.length ? `Pesquisa feita: ${n.length} nichos novos.` : 'Pesquisa feita: nada de novo.'
  })
}

export async function produceNow(formData: FormData) {
  const nicheId = String(formData.get('niche_id') || '') || undefined
  await attempt(async () => {
    const p = await produceOne(nicheId)
    return p ? `Produto criado: ${p.slug} (${p.status})` : 'Não há nichos ativos.'
  })
}

export async function setNiche(formData: FormData) {
  const id = String(formData.get('id'))
  const status = String(formData.get('status'))
  if (!['idea', 'active', 'dropped'].includes(status)) back('Estado inválido')
  await attempt(async () => {
    const { error } = await db().from('niches').update({ status }).eq('id', id)
    if (error) throw error
    return `Nicho atualizado para ${status}.`
  })
}

export async function setProduct(formData: FormData) {
  const id = String(formData.get('id'))
  const status = String(formData.get('status')) as Product['status']
  if (!['review', 'published', 'archived'].includes(status)) back('Estado inválido')
  await attempt(async () => {
    await setProductStatus(id, status)
    return `Produto atualizado para ${status}.`
  })
}

export async function etsyDraft(formData: FormData) {
  const id = String(formData.get('id'))
  await attempt(async () => {
    const { data, error } = await db().from('products').select('*').eq('id', id).single()
    if (error) throw error
    const listingId = await createEtsyDraft(data as Product)
    return `Rascunho criado no Etsy (listing ${listingId}). Revê e publica no Etsy.`
  })
}
