import { NextResponse, after } from 'next/server'
import { z } from 'zod'
import { sendListingToEtsy } from '@/lib/etsy'
import { mayCallByToken } from '@/lib/gemini'
import { REVIEW_ACTIONS, getTask, rebuildFiles, reviewTask, runQueue, signedFiles } from '@/lib/gemini-producao'
import { getListing } from '@/lib/listings'
import { agentFromRequest, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

type Ctx = { params: Promise<{ id: string }> }
const uuid = (s: string) => z.uuid().safeParse(s).success

/** Tudo sobre uma tarefa: brief, contexto enviado, resultados de cada tentativa, chamadas e links dos ficheiros (1 hora). */
export async function GET(req: Request, { params }: Ctx) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (agent === 'gemini') return NextResponse.json({ error: 'O Gemini não lê a fila por token.' }, { status: 403 })
  const { id } = await params
  try {
    const [t] = await Promise.all([uuid(id) ? getTask(id) : Promise.resolve(null), touchPresence(agent)])
    if (!t) return NextResponse.json({ error: 'Tarefa não encontrada.' }, { status: 404 })
    const resultados = await Promise.all(t.outputs.map(async (o) => ({ ...o, files: await signedFiles(o.files) })))
    return NextResponse.json({ tarefa: t.task, resultados, chamadas: t.calls })
  } catch {
    console.error('gemini tarefa GET')
    return NextResponse.json({ error: 'Não consegui ler a tarefa.' }, { status: 500 })
  }
}

const body = z
  .object({
    acao: z.enum(REVIEW_ACTIONS),
    /** referência ao ok no registo do Muse: obrigatória em "aprovar" */
    registo: z.string().trim().max(300).optional(),
    nota: z.string().max(2000).optional(),
    /** só ao aprovar um produto: cria também o RASCUNHO no Etsy (grátis, não publica) */
    rascunho_etsy: z.boolean().optional(),
  })
  .strict()

/** Decisão do Muse: aprovar, rejeitar, refazer (gasta outra chamada) ou voltar a gerar os ficheiros. */
export async function POST(req: Request, { params }: Ctx) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (!mayCallByToken(agent)) return NextResponse.json({ error: 'Só o Muse ou o António decidem.' }, { status: 403 })
  const { id } = await params
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!uuid(id) || !parsed.success) return NextResponse.json({ error: `Pedido inválido: acao (${REVIEW_ACTIONS.join(', ')}), registo, nota, rascunho_etsy.` }, { status: 400 })
  const p = parsed.data
  try {
    const [r] = await Promise.all([reviewTask('muse', { id, ...p }), touchPresence(agent)])
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    if (p.acao === 'refazer') after(() => runQueue())
    if (p.acao === 'ficheiros') after(() => rebuildFiles(id))
    if (p.acao === 'aprovar' && p.rascunho_etsy && r.listing_id) {
      const listing = await getListing(r.listing_id)
      // o erro, se houver, fica gravado no anúncio
      if (listing) after(() => sendListingToEtsy(listing).then(() => {}, () => {}))
    }
    return NextResponse.json({ estado: r.state, anuncio: r.listing_id })
  } catch {
    console.error('gemini tarefa POST')
    return NextResponse.json({ error: 'Não consegui gravar a decisão.' }, { status: 500 })
  }
}
