import { NextResponse } from 'next/server'
import { startOAuth } from '@/lib/etsy'

export const runtime = 'nodejs'

export async function GET() {
  const { url, verifier, state } = startOAuth()
  const res = NextResponse.redirect(url, 302)
  const opts = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/api/etsy', maxAge: 600 }
  res.cookies.set('etsy_verifier', verifier, opts)
  res.cookies.set('etsy_state', state, opts)
  return res
}
