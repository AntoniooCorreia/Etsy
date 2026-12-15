'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { LEVELS, type Level, type PruneSettings } from '@/lib/prune-score'
import { analyze, runPruner, savePruneSettings, toggleListing } from '@/lib/pruner'
import { verifiedAdmin } from '@/lib/session'

const PAGE = '/admin/limpeza'

async function guard() {
  if (!(await verifiedAdmin())) redirect('/login')
}
function go(msg: string, kind: 'ok' | 'error' = 'ok', extra = ''): never {
  redirect(`${PAGE}?${kind}=${encodeURIComponent(msg)}${extra}`)
}

/** Lê tudo do Etsy, analisa e (em modo automático) age — corre em segundo plano. */
export async function runNow() {
  await guard()
  after(async () => {
    try {
      await runPruner({ force: true })
    } catch {
      /* o estado fica gravado em pruner_state */
    }
  })
  revalidatePath(PAGE)
  go('A analisar a loja em segundo plano (1 a 3 minutos com 1000 anúncios)…', 'ok', '&live=1')
}

export async function saveSettings(formData: FormData) {
  await guard()
  const level = String(formData.get('level')) as Level
  const mode = String(formData.get('mode')) as PruneSettings['mode']
  const num = (k: string, min: number, max: number, def: number) => {
    const v = Number(formData.get(k))
    return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def
  }
  if (!LEVELS[level] || !['off', 'report', 'auto'].includes(mode)) go('Valores inválidos.', 'error')
  await savePruneSettings({
    level,
    mode,
    minAgeDays: num('minAgeDays', 30, 730, 120),
    protectFavorites: num('protectFavorites', 1, 500, 10),
    dailyCap: num('dailyCap', 0, 1000, 150),
  })
  await analyze().catch(() => null) // recalcula as decisões com as novas regras (sem tocar no Etsy)
  revalidatePath(PAGE)
  go('Regras guardadas e decisões recalculadas.')
}

export async function protect(formData: FormData) {
  await guard()
  const id = Number(formData.get('id'))
  const on = formData.get('on') === '1'
  const { data } = await db().from('inventory').select('cut_by_us,auto_renew').eq('listing_id', id).single()
  await db().from('inventory').update({ protected: on }).eq('listing_id', id)
  if (on && data?.cut_by_us && !data.auto_renew) {
    try {
      await toggleListing(id, true)
    } catch (e) {
      go(`Protegido, mas não consegui religar a renovação: ${(e as Error).message}`, 'error')
    }
  }
  await analyze().catch(() => null)
  revalidatePath(PAGE)
  go(on ? 'Anúncio protegido: nunca será cortado.' : 'Proteção retirada.')
}

export async function renew(formData: FormData) {
  await guard()
  const id = Number(formData.get('id'))
  const on = formData.get('on') === '1'
  try {
    await toggleListing(id, on)
  } catch (e) {
    go((e as Error).message, 'error')
  }
  revalidatePath(PAGE)
  go(on ? 'Renovação religada e anúncio protegido.' : 'Renovação desligada: o anúncio sai no fim do período.')
}

/** Desliga a renovação de TODOS os candidatos de uma vez (sem limite diário). Só age com vendas lidas. */
export async function cutAllNow() {
  await guard()
  after(async () => {
    try {
      await runPruner({ cutAll: true })
    } catch {
      /* o estado fica gravado em pruner_state */
    }
  })
  revalidatePath(PAGE)
  go('A cortar todos os candidatos em segundo plano (~2 min para 800). A página atualiza sozinha.', 'ok', '&live=1&tab=off')
}
