import { cache } from 'react'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { env } from './env'

/** Cliente Supabase Auth ligado aos cookies do pedido (só para login/sessão). */
export async function authClient() {
  const store = await cookies()
  return createServerClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options)
        } catch {
          // chamado a partir de um Server Component: o proxy trata da renovação
        }
      },
    },
  })
}

export function isAdminEmail(email: string | null | undefined) {
  return !!email && email.trim().toLowerCase() === env.adminEmail()
}

/**
 * Devolve o administrador (id + email) ou null.
 * getClaims() valida o JWT localmente quando o projeto usa chaves assimétricas (sem ida ao servidor
 * de Auth); com chaves antigas faz o mesmo que getUser(). cache() evita repetir no mesmo pedido.
 */
export const currentAdmin = cache(async () => {
  const { data } = await (await authClient()).auth.getClaims()
  const claims = data?.claims
  const email = typeof claims?.email === 'string' ? claims.email : null
  return claims && isAdminEmail(email) ? { id: String(claims.sub), email: email as string } : null
})

/**
 * Para ações que mudam coisas (cortar, enviar, guardar): confirma no servidor de Auth que a sessão
 * continua válida (apanha sessões terminadas ou revogadas antes de o token expirar).
 */
export async function verifiedAdmin() {
  const { data } = await (await authClient()).auth.getUser()
  return data.user && isAdminEmail(data.user.email) ? data.user : null
}
