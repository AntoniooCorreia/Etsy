import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Protege o painel e as rotas privadas com a sessão do Supabase Auth.
 * Só o email em ADMIN_EMAIL entra.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const admin = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  if (!url || !key || !admin) {
    return new NextResponse('Faltam NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY ou ADMIN_EMAIL', { status: 503 })
  }

  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
      },
    },
  })

  // getClaims valida o JWT (localmente com chaves assimétricas) e renova a sessão quando expira
  const { data } = await supabase.auth.getClaims()
  const email = data?.claims?.email
  const ok = typeof email === 'string' && email.trim().toLowerCase() === admin
  if (ok) return response

  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  }
  const login = new URL('/login', request.url)
  login.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)
  return NextResponse.redirect(login)
}

export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*', '/api/etsy/:path*'],
}
