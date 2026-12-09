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

/** Devolve o utilizador se for o administrador, senão null. */
export async function currentAdmin() {
  const { data } = await (await authClient()).auth.getUser()
  return data.user && isAdminEmail(data.user.email) ? data.user : null
}
