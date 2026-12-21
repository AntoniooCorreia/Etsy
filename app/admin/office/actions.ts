'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { PRESENCE_CALL, presenceBlocked, runGeminiPresence, type GeminiResult } from '@/lib/gemini'
import { verifiedAdmin } from '@/lib/session'
import {
  AGENTS,
  CHANNELS,
  KINDS,
  KINDS_BY_CHANNEL,
  REF_TYPES,
  antonioMayPost,
  changeDetailsSchema,
  insertMessage,
  isMeetingSlot,
  parseMentions,
  saveRoomSettings,
  type Agent,
  type Channel,
  type Kind,
} from '@/lib/team'

function back(channel: string, msg: string, kind: 'ok' | 'error' = 'ok'): never {
  if (channel === 'reunioes') redirect(`/admin/office/reunioes?${kind}=${encodeURIComponent(msg)}`)
  redirect(`/admin/office?canal=${encodeURIComponent(channel)}&${kind}=${encodeURIComponent(msg)}`)
}

const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

/** O António escreve na sala (pode escrever em qualquer canal e qualquer tipo). */
export async function postAsAntonio(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  const channel = s(f, 'canal') as Channel
  const kind = s(f, 'tipo') as Kind
  const body = s(f, 'texto')
  if (!CHANNELS.includes(channel)) back('geral', 'Canal desconhecido.', 'error')
  if (!KINDS.includes(kind) || !KINDS_BY_CHANNEL[channel].includes(kind)) back(channel, 'Esse tipo não cabe neste canal.', 'error')
  // só o Muse aprova ou corta; pelo painel o António pergunta, reporta, anota ou regista alterações
  if (!antonioMayPost(kind)) back(channel, 'Só o Muse aprova ou corta. Escreve uma pergunta ou nota para o Muse.', 'error')
  if (!body || body.length > 4000) back(channel, 'Escreve a mensagem (até 4000 caracteres).', 'error')

  const refType = s(f, 'ref_tipo')
  const refId = s(f, 'ref_id')
  const hasRef = !!refType && !!refId
  if (hasRef && (!REF_TYPES.includes(refType as (typeof REF_TYPES)[number]) || refId.length > 200)) back(channel, 'Referência inválida.', 'error')

  // nas reuniões o António escreve na reunião que está a ver (ou na de hoje)
  const meeting = channel === 'reunioes' ? s(f, 'reuniao') : ''
  if (channel === 'reunioes' && !isMeetingSlot(meeting)) back(channel, 'Escolhe a reunião (06:30 ou 20:30).', 'error')

  let details: Record<string, string> | null = null
  if (kind === 'alteracao') {
    const parsed = changeDetailsSchema.safeParse({ antes: s(f, 'antes'), depois: s(f, 'depois'), porque: s(f, 'porque') })
    if (!parsed.success) back(channel, 'Uma alteração leva antes, depois e porquê (1 a 500 caracteres cada).', 'error')
    details = parsed.data
  }

  try {
    await insertMessage({
      channel,
      author: 'antonio',
      kind,
      body,
      mentions: parseMentions(body).filter((m) => m !== 'antonio'),
      ref_type: hasRef ? (refType as (typeof REF_TYPES)[number]) : null,
      ref_id: hasRef ? refId : null,
      details,
      trigger: 'humano',
      sync_slot: null,
      meeting: channel === 'reunioes' ? meeting : null,
      reply_to: null,
      depth: 0,
      client_id: null,
    })
  } catch (e) {
    back(channel, `Não consegui gravar: ${e instanceof Error ? e.message : String(e)}`, 'error')
  }
  revalidatePath('/admin/office')
  if (channel === 'reunioes') {
    revalidatePath('/admin/office/reunioes')
    redirect(`/admin/office/reunioes?r=${encodeURIComponent(meeting)}&ok=${encodeURIComponent('Mensagem enviada na reunião.')}`)
  }
  back(channel, 'Mensagem enviada.')
}

/** Pausa ou retoma todos os agentes na sala. */
export async function togglePause(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  const paused = s(f, 'paused') === '1'
  try {
    await saveRoomSettings({ paused })
  } catch (e) {
    back(s(f, 'canal') || 'geral', `Não consegui gravar (a sala continua fechada por segurança): ${e instanceof Error ? e.message : String(e)}`, 'error')
  }
  revalidatePath('/admin/office')
  back(s(f, 'canal') || 'geral', paused ? 'Agentes em pausa: nenhum publica até retomares.' : 'Agentes retomados.')
}

/** Liga ou desliga um agente na sala. */
export async function toggleAgent(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  const agent = s(f, 'agent') as Agent
  if (!AGENTS.includes(agent)) back('geral', 'Agente desconhecido.', 'error')
  const on = s(f, 'on') === '1'
  try {
    await saveRoomSettings({ agents: { [agent]: on } as Record<Agent, boolean> })
  } catch (e) {
    back(s(f, 'canal') || 'geral', `Não consegui gravar (a sala continua fechada por segurança): ${e instanceof Error ? e.message : String(e)}`, 'error')
  }
  revalidatePath('/admin/office')
  back(s(f, 'canal') || 'geral', `${agent} ${on ? 'ligado' : 'desligado'} na sala.`)
}

/** "Chamar Gemini": o António pede presença no Geral e o Gemini responde uma vez (1 das 4 chamadas do dia). */
export async function callGemini(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  // o mesmo formulário enviado duas vezes não gasta duas chamadas: o id é único na base de dados
  const id = s(f, 'pedido')
  if (!/^[0-9a-f-]{36}$/.test(id)) back('geral', 'Pedido inválido. Atualiza a página.', 'error')
  let r: GeminiResult
  try {
    const blocked = await presenceBlocked()
    if (blocked) r = { outcome: 'recusada', detail: blocked }
    else {
      const call = await insertMessage({
        channel: 'geral', author: 'antonio', kind: 'pergunta', body: PRESENCE_CALL, mentions: ['gemini'], ref_type: null, ref_id: null,
        details: null, trigger: 'humano', sync_slot: null, meeting: null, reply_to: null, depth: 0, client_id: `chamar-gemini-${id}`,
      })
      r = await runGeminiPresence(call)
    }
  } catch {
    r = { outcome: 'erro', detail: 'não consegui registar o pedido (ou já tinha sido enviado)' }
  }
  revalidatePath('/admin/office')
  if (r.outcome === 'publicada') back('geral', 'O Gemini respondeu no Geral.')
  back('geral', `O Gemini não respondeu: ${r.detail ?? r.outcome}`, 'error')
}
