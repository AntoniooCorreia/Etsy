import { NextResponse, type NextRequest } from 'next/server'
import { finishOAuth } from '@/lib/etsy'
import { env } from '@/lib/env'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const verifier = req.cookies.get('etsy_verifier')?.value
  if (!code || !verifier || state !== req.cookies.get('etsy_state')?.value) {
    return new NextResponse('Pedido OAuth inválido — tenta ligar o Etsy outra vez.', { status: 400 })
  }
  try {
    await finishOAuth(code, verifier)
  } catch (err) {
    return new NextResponse(`Falha a ligar o Etsy: ${(err as Error).message}`, { status: 500 })
  }
  const res = NextResponse.redirect(new URL('/admin/definicoes?etsy=ok', env.siteUrl()), 302)
  res.cookies.set('etsy_verifier', '', { path: '/api/etsy', maxAge: 0 })
  res.cookies.set('etsy_state', '', { path: '/api/etsy', maxAge: 0 })
  return res
}
