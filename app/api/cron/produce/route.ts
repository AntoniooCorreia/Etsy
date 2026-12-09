import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runProduce } from '@/lib/pipeline'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(req: Request) {
  if (!isCronRequest(req)) return new NextResponse('Unauthorized', { status: 401 })
  try {
    const products = await runProduce()
    return NextResponse.json({ ok: true, products })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
