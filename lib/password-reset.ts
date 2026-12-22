import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { db } from './db'
import { env } from './env'

/** O bcrypt só usa os primeiros 72 bytes; o Supabase Auth recusa passwords maiores. */
export const PASSWORD_MIN = 12
const PASSWORD_MAX_BYTES = 72

/** Compara em tempo constante, sem revelar o comprimento (compara os hashes). */
export function sameSecret(a: string, b: string) {
  const h = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(h(a), h(b))
}

/** Problemas da password nova, vistos antes de gastar uma tentativa. null = serve. */
export function passwordProblem(password: string, confirm: string) {
  if (password.length < PASSWORD_MIN) return `A password tem de ter pelo menos ${PASSWORD_MIN} caracteres.`
  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) return 'A password é demasiado longa (máximo 72 caracteres, menos com acentos).'
  if (password !== confirm) return 'As passwords não coincidem.'
  return null
}

const hashIp = (ip: string) => createHmac('sha256', env.supabaseServiceKey()).update(`reset:${ip}`).digest('hex').slice(0, 16)

export type ResetResult = 'ok' | 'negado' | 'password_recusada' | 'incerto'

/**
 * Repõe a password do administrador. Precisa de um pedido aberto na base de dados (uso único, com prazo),
 * do email do administrador e do código de configuração. Nunca regista o email, o código nem a password.
 */
export async function resetAdminPassword(input: { email: string; code: string; password: string; ip: string }): Promise<ResetResult> {
  const ip = hashIp(input.ip)
  const { data, error } = await db().rpc('password_reset_attempt', { p_ip_hash: ip })
  if (error) throw new Error('password_reset_attempt falhou')
  const open = (data as { reset_id: string; user_id: string }[] | null)?.[0]

  // as duas comparações correm sempre, para o tempo não dizer qual falhou
  const setupCode = env.adminPassword()
  const codeOk = sameSecret(input.code, setupCode)
  const emailOk = sameSecret(input.email.trim().toLowerCase(), env.adminEmail())
  if (!open || !setupCode || !codeOk || !emailOk) return 'negado'

  // o pedido tem de ser da conta do administrador, e de mais nenhuma
  const { data: found, error: findError } = await db().auth.admin.getUserById(open.user_id)
  if (findError || found.user?.email?.toLowerCase() !== env.adminEmail()) return 'negado'

  const claim = await db().rpc('password_reset_claim', { p_reset: open.reset_id, p_ip_hash: ip })
  if (claim.error || claim.data !== true) return 'negado'

  const finish = async (event: 'concluido' | 'recusado' | 'incerto') => {
    const { error } = await db().rpc('password_reset_finish', { p_reset: open.reset_id, p_event: event, p_ip_hash: ip })
    if (error) console.error('password_reset_finish falhou', event)
  }
  // só a password desta conta muda; o Supabase Auth termina as sessões desta conta e de mais nenhuma
  const { error: updateError } = await db().auth.admin.updateUserById(open.user_id, { password: input.password })
  if (!updateError) {
    await finish('concluido')
    return 'ok'
  }
  // 4xx: o Auth recusou e nada mudou, o pedido volta a servir. Outro erro: pode ter mudado, o pedido fica gasto.
  const refused = !!updateError.status && updateError.status >= 400 && updateError.status < 500
  await finish(refused ? 'recusado' : 'incerto')
  return refused ? 'password_recusada' : 'incerto'
}
