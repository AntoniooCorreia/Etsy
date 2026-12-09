'use server'

import { timingSafeEqual } from 'node:crypto'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { env } from '@/lib/env'
import { authClient, isAdminEmail } from '@/lib/session'

function back(mode: 'entrar' | 'criar', error: string, next?: string): never {
  const q = new URLSearchParams({ erro: error })
  if (mode === 'criar') q.set('modo', 'criar')
  if (next) q.set('next', next)
  redirect(`/login?${q}`)
}

function safeNext(raw: FormDataEntryValue | null) {
  const n = typeof raw === 'string' ? raw : ''
  return n.startsWith('/admin') ? n : '/admin'
}

function sameSecret(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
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

  const setupCode = env.adminPassword()
  if (!setupCode || !sameSecret(code, setupCode)) back('criar', 'Código de configuração inválido.')
  if (!isAdminEmail(email)) back('criar', 'Este email não tem acesso ao painel.')
  if (password.length < 12) back('criar', 'A password tem de ter pelo menos 12 caracteres.')
  if (password !== confirm) back('criar', 'As passwords não coincidem.')

  const { error } = await db().auth.admin.createUser({ email, password, email_confirm: true })
  if (error) {
    const exists = /already|registered|exists/i.test(error.message)
    back(exists ? 'entrar' : 'criar', exists ? 'A conta já existe — entra com a tua password.' : `Não foi possível criar a conta: ${error.message}`)
  }

  const { error: loginError } = await (await authClient()).auth.signInWithPassword({ email, password })
  if (loginError) back('entrar', 'Conta criada. Entra com a tua password.')
  redirect('/admin')
}

export async function signOut() {
  await (await authClient()).auth.signOut()
  redirect('/login')
}
