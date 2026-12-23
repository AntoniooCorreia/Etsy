import { NextResponse, after } from 'next/server'
import { geminiConfigured, runGeminiMeeting, triggersGemini } from '@/lib/gemini'
import {
  CHANNELS,
  agentFromRequest,
  agentPostSchema,
  checkAgentPost,
  countRecent,
  findByClientId,
  getMessage,
  insertMessage,
  isMeetingSlot,
  listMessages,
  parseMentions,
  roomSettings,
  touchPresence,
  type Channel,
} from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// folga para a resposta do Gemini depois do resumo do Muse (a chamada tem um timeout próprio de 15 s)
export const maxDuration = 60

const unauthorized = () => NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })

/**
 * Sala da equipa: os agentes leem mensagens.
 * GET /api/sala/mensagens?canal=geral&desde=<ISO>&antes=<ISO>&reuniao=AAAA-MM-DD%2020:30&limite=50
 * Cabeçalho: Authorization: Bearer <token do agente>
 */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return unauthorized()
  const u = new URL(req.url)
  const canal = u.searchParams.get('canal')
  if (canal && !CHANNELS.includes(canal as Channel)) return NextResponse.json({ error: 'Canal desconhecido.' }, { status: 400 })
  const desde = u.searchParams.get('desde') ?? undefined
  if (desde && Number.isNaN(Date.parse(desde))) return NextResponse.json({ error: '"desde" tem de ser uma data ISO.' }, { status: 400 })
  const antes = u.searchParams.get('antes') ?? undefined
  if (antes && Number.isNaN(Date.parse(antes))) return NextResponse.json({ error: '"antes" tem de ser uma data ISO.' }, { status: 400 })
  const reuniao = u.searchParams.get('reuniao') ?? undefined
  if (reuniao && !isMeetingSlot(reuniao)) return NextResponse.json({ error: '"reuniao" é "AAAA-MM-DD 06:30" ou "AAAA-MM-DD 20:30".' }, { status: 400 })
  const limite = Number(u.searchParams.get('limite') ?? 50) || 50
  try {
    const [mensagens] = await Promise.all([
      listMessages({
        channel: (canal as Channel) || undefined,
        since: desde ? new Date(desde).toISOString() : undefined,
        before: antes ? new Date(antes).toISOString() : undefined,
        meeting: reuniao,
        limit: limite,
      }),
      touchPresence(agent),
    ])
    return NextResponse.json({ agente: agent, mensagens })
  } catch (e) {
    console.error('sala GET', e)
    return NextResponse.json({ error: 'Não consegui ler as mensagens.' }, { status: 500 })
  }
}

/**
 * Sala da equipa: um agente publica uma mensagem.
 * Só em dois casos: gatilho "sync" (dentro da janela de um sync) ou "chamado"
 * (responde uma vez a uma mensagem que o menciona e que não é resposta de outro agente).
 */
export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return unauthorized()

  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corpo JSON inválido.' }, { status: 400 })
  }
  const parsed = agentPostSchema.safeParse(json)
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.', detalhes: parsed.error.issues }, { status: 400 })
  const post = parsed.data

  try {
    if (post.id_cliente) {
      const [dup] = await Promise.all([findByClientId(agent, post.id_cliente), touchPresence(agent)])
      if (dup) return NextResponse.json({ mensagem: dup, repetido: true })
    }
    const [settings, sentLastHour, parent] = await Promise.all([
      roomSettings(),
      countRecent(agent),
      post.em_resposta_a ? getMessage(post.em_resposta_a) : Promise.resolve(null),
      touchPresence(agent),
    ])
    const decision = checkAgentPost({ agent, post, now: new Date(), settings, sentLastHour, parent })
    if (!decision.ok) return NextResponse.json({ error: decision.error }, { status: decision.status })

    const mensagem = await insertMessage({
      channel: post.canal,
      author: agent,
      kind: post.tipo,
      body: post.texto,
      mentions: parseMentions(post.texto).filter((m) => m !== agent),
      ref_type: post.referencia?.tipo ?? null,
      ref_id: post.referencia?.id ?? null,
      details: post.detalhes ?? null,
      trigger: post.gatilho,
      sync_slot: decision.sync_slot,
      meeting: decision.meeting ?? null,
      reply_to: post.em_resposta_a ?? null,
      depth: post.gatilho === 'chamado' ? 1 : 0,
      client_id: post.id_cliente ?? null,
    })
    // o resumo do Muse já está gravado: o Gemini responde depois de a resposta deste pedido seguir
    if (geminiConfigured() && triggersGemini(mensagem)) after(() => runGeminiMeeting(mensagem))
    return NextResponse.json({ mensagem }, { status: 201 })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // 23505 = chave repetida; as exceções "anti-ciclo" vêm do gatilho da base de dados
    const code = (e as { code?: string })?.code
    if (code === '23505') {
      const why = msg.includes('team_messages_one_sync') || msg.includes('team_messages_one_per_meeting')
        ? 'Já falaste neste sync / nesta reunião (uma mensagem por agente).'
        : msg.includes('team_messages_one_reply')
          ? 'Já respondeste a esta chamada.'
          : 'id_cliente repetido.'
      return NextResponse.json({ error: why }, { status: 409 })
    }
    if (/anti-ciclo|chamada inexistente/.test(msg)) return NextResponse.json({ error: msg }, { status: 409 })
    console.error('sala POST', e)
    return NextResponse.json({ error: 'Não consegui gravar a mensagem.' }, { status: 500 })
  }
}
