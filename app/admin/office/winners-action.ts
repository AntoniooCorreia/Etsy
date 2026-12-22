'use server'

import { verifiedAdmin } from '@/lib/session'
import { cleanNote, parseListingRef, setWinner } from '@/lib/winners'

export type WinnerForm = { ok?: string; error?: string }

/** O António aponta ou retira um vencedor no quadro. Só mexe na marca, nunca no anúncio nem no Etsy. */
export async function changeWinner(_prev: WinnerForm, f: FormData): Promise<WinnerForm> {
  if (!(await verifiedAdmin())) return { error: 'A sessão terminou. Entra outra vez.' }
  const id = parseListingRef(String(f.get('anuncio') ?? ''))
  if (id === null) return { error: 'Cola o link do anúncio no Etsy ou o número dele.' }
  const note = cleanNote(String(f.get('nota') ?? ''))
  if (note.length > 200) return { error: 'A nota vai até 200 caracteres.' }
  const on = f.get('vencedor') !== '0'
  try {
    const r = await setWinner('antonio', id, on, note)
    return r.ok ? { ok: `${on ? 'Vencedor apontado' : 'Retirado dos vencedores'}: ${r.name.slice(0, 80)}` } : { error: r.error }
  } catch (e) {
    console.error('vencedores: não consegui gravar', e)
    return { error: 'Não consegui gravar.' }
  }
}
