import { z } from 'zod'
import { db } from './db'
import { agentFromRequest, roomSettings, touchPresence, type Agent, type RoomSettings } from './team'

/**
 * Produtos vencedores apontados pela equipa: três colunas em shop.inventory (winner_at, winner_by, winner_note).
 * Aponta o António (sessão do painel) ou o Muse (token dele). O sistema nunca aponta sozinho.
 */
export type WinnerBy = 'muse' | 'antonio'

/** Aceita o número do anúncio ou o link dele no Etsy (também o de edição). */
export function parseListingRef(raw: string): number | null {
  const s = raw.trim()
  const m = /^(\d{6,15})$/.exec(s) ?? /^https?:\/\/(?:[\w-]+\.)*etsy\.com\/\S*?\/(\d{6,15})(?:[/?#]|$)/i.exec(s)
  return m ? Number(m[1]) : null
}

export const cleanNote = (s: string) => s.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()

export type WinnerResult = { ok: true; name: string } | { ok: false; status: number; error: string }

export async function setWinner(by: WinnerBy, listingId: number, on: boolean, note = ''): Promise<WinnerResult> {
  const patch = on ? { winner_at: new Date().toISOString(), winner_by: by, winner_note: note || null } : { winner_at: null, winner_by: null, winner_note: null }
  const { data, error } = await db().from('inventory').update(patch).eq('listing_id', listingId).select('title')
  if (error) throw new Error(error.message)
  if (!data.length) return { ok: false, status: 404, error: 'Não encontrei esse anúncio na loja. Os publicados hoje só entram na lista depois da leitura diária das 06:10.' }
  // as views e os favoritos dele leem-se já na próxima volta
  if (on) await db().from('kpi_cache').update({ next_at: new Date().toISOString() }).eq('key', 'tracked').eq('failures', 0)
  return { ok: true, name: data[0].title as string }
}

const postSchema = z
  .object({
    anuncio: z.union([z.number().int().positive(), z.string().max(500)]).transform((v, ctx) => {
      const id = parseListingRef(String(v))
      if (id === null) ctx.addIssue({ code: 'custom', message: 'número do anúncio ou link do Etsy' })
      return id ?? 0
    }),
    vencedor: z.boolean(),
    nota: z.string().max(1000).transform(cleanNote).pipe(z.string().max(200)).optional(),
  })
  .strict()

export type WinnerDeps = {
  settings: () => Promise<RoomSettings>
  set: typeof setWinner
  touchPresence?: (agent: Agent) => Promise<unknown>
}

/** POST /api/sala/vencedores: só com o token do Muse. Respeita a pausa da sala. */
export async function handleWinner(
  req: Request,
  deps: WinnerDeps = { settings: () => roomSettings(), set: setWinner, touchPresence: (agent) => touchPresence(agent) },
): Promise<Response> {
  const fail = (status: number, error: string) => Response.json({ error }, { status })
  const agent = agentFromRequest(req)
  if (!agent) return fail(401, 'Token em falta ou inválido.')
  if (agent !== 'muse') return fail(403, 'Só o Muse (ou o António, no Office) aponta vencedores.')
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return fail(400, 'Corpo JSON inválido.')
  }
  const parsed = postSchema.safeParse(json)
  if (!parsed.success) return fail(400, `Pedido inválido: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
  try {
    const [s] = await Promise.all([deps.settings(), deps.touchPresence?.(agent)])
    if (s.readError) return fail(503, `Sala fechada: ${s.readError}.`)
    if (s.paused) return fail(423, 'Sala em pausa pelo António.')
    if (!s.agents.muse) return fail(403, 'O Muse está desligado na sala.')
    const r = await deps.set('muse', parsed.data.anuncio, parsed.data.vencedor, parsed.data.nota)
    return r.ok ? Response.json({ anuncio: parsed.data.anuncio, vencedor: parsed.data.vencedor, titulo: r.name }) : fail(r.status, r.error)
  } catch (e) {
    console.error('sala vencedores: não consegui gravar', e)
    return fail(500, 'Não consegui gravar.')
  }
}
