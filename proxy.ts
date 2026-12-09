import { NextResponse, type NextRequest } from 'next/server'

/** Protege o /admin e as rotas da Etsy com Basic Auth (utilizador "admin", senha ADMIN_PASSWORD). */
export function proxy(request: NextRequest) {
  const password = process.env.ADMIN_PASSWORD
  if (!password) {
    return new NextResponse('ADMIN_PASSWORD não está definida', { status: 503 })
  }
  const header = request.headers.get('authorization') ?? ''
  const [scheme, encoded] = header.split(' ')
  if (scheme === 'Basic' && encoded) {
    const decoded = atob(encoded)
    const sep = decoded.indexOf(':')
    const user = decoded.slice(0, sep)
    const pass = decoded.slice(sep + 1)
    if (user === 'admin' && pass === password) return NextResponse.next()
  }
  return new NextResponse('Autenticação necessária', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="admin"' },
  })
}

export const config = {
  matcher: ['/admin/:path*', '/api/etsy/:path*', '/api/admin/:path*'],
}
