'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { env } from '@/lib/env'
import { passwordProblem, resetAdminPassword, sameSecret, type ResetResult } from '@/lib/password-reset'
import { authClient, isAdminEmail } from '@/lib/session'

function back(mode: 'entrar' | 'criar' | 'repor', error: string, next?: string): never {
  const q = new URLSearchParams({ erro: error })
  if (mode !== 'entrar') q.set('modo', mode)
  if (next) q.set('next', next)
  redirect(`/login?${q}`)
}

function safeNext(raw: FormDataEntryValue | null) {
  const n = typeof raw === 'string' ? raw : ''
  return n.startsWith('/admin') ? n : '/admin'
}

export async function signIn(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const password = String(formData.get('password') ?? '')
  const next = safeNext(formData.get('next'))
  if (!isAdminEmail(email)) back('entrar', 'Email ou password errados.', next)

  const { error } = await (await authClient()).auth.signInWithPassword({ email, password })
  if (error) back('entrar', 'Email ou password errados.', next)
  redirect(next)
}

/** Primeiro acesso: cria a conta do administrador. Exige o código de configuração (ADMIN_PASSWORD). */
export async function createAccount(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  const code = String(formData.get('code') ?? '')

  // depois do primeiro acesso isto fica fechado: senão servia para adivinhar o código sem limite de tentativas
  const { data: users, error: listError } = await db().auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (listError) back('criar', 'Não foi possível confirmar o acesso. Tenta mais tarde.')
  if (users.users.some((u) => isAdminEmail(u.email))) back('entrar', 'O primeiro acesso já foi feito. Entra com a tua password.')

  const setupCode = env.adminPassword()
  if (!setupCode || !sameSecret(code, setupCode)) back('criar', 'Código de configuração inválido.')
  if (!isAdminEmail(email)) back('criar', 'Este email não tem acesso ao painel.')
  const problem = passwordProblem(password, confirm)
  if (problem) back('criar', problem)

  const { error } = await db().auth.admin.createUser({ email, password, email_confirm: true })
  if (error) {
    const exists = /already|registered|exists/i.test(error.message)
    back(exists ? 'entrar' : 'criar', exists ? 'A conta já existe — entra com a tua password.' : `Não foi possível criar a conta: ${error.message}`)
  }

  const { error: loginError } = await (await authClient()).auth.signInWithPassword({ email, password })
  if (loginError) back('entrar', 'Conta criada. Entra com a tua password.')
  redirect('/admin')
}

/** Repor a password: só funciona com um pedido aberto (ver supabase/migrations/20261229_password_reset.sql). */
export async function resetPassword(formData: FormData) {
  const password = String(formData.get('password') ?? '')
  const problem = passwordProblem(password, String(formData.get('confirm') ?? ''))
  if (problem) back('repor', problem)

  const h = await headers()
  // na Vercel, x-real-ip é escrito pela plataforma e o visitante não o consegue falsificar
  const ip = h.get('x-real-ip') ?? 'desconhecido'
  let result: ResetResult
  try {
    result = await resetAdminPassword({
      email: String(formData.get('email') ?? ''),
      code: String(formData.get('code') ?? ''),
      password,
      ip,
    })
  } catch {
    console.error('Repor password: erro interno')
    result = 'negado'
  }
  if (result === 'ok') redirect('/login?ok=password')
  if (result === 'password_recusada') back('repor', 'Essa password foi recusada. Escolhe outra, mais longa e menos comum.')
  if (result === 'incerto') back('entrar', 'Não foi possível confirmar a mudança. Tenta entrar com a password nova.')
  back('repor', 'Não foi possível repor a password. Confirma os dados. O pedido pode ter expirado, já ter sido usado ou ter tentativas a mais.')
}

export async function signOut() {
  await (await authClient()).auth.signOut()
  redirect('/login')
}
