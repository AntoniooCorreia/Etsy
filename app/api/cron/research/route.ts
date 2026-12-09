import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runResearch } from '@/lib/pipeline'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(req: Request) {
  if (!isCronRequest(req)) return new NextResponse('Unauthorized', { status: 401 })
  try {
    const niches = await runResearch()
    return NextResponse.json({ ok: true, proposed: niches.map((n) => n.slug) })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
