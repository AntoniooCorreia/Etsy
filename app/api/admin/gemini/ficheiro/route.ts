import { NextResponse } from 'next/server'
import { fetchDriveFile, storedRef } from '@/lib/listings'
import { currentAdmin } from '@/lib/session'

export const runtime = 'nodejs'

/** Mostra ao António um ficheiro feito pelo servidor. Só a pasta gemini/ do storage privado. */
export async function GET(req: Request) {
  if (!(await currentAdmin())) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const path = new URL(req.url).searchParams.get('c') ?? ''
  if (!/^gemini\/[0-9a-f-]{36}\/[1-9]\/[a-z0-9.-]+$/.test(path)) return NextResponse.json({ error: 'Ficheiro inválido.' }, { status: 400 })
  try {
    const { bytes, type } = await fetchDriveFile(storedRef(path))
    const inline = type.startsWith('image/') || type === 'application/pdf'
    return new NextResponse(bytes, {
      headers: { 'Content-Type': type, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${path.split('/').pop()}"`, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    })
  } catch {
    return NextResponse.json({ error: 'Ficheiro não encontrado.' }, { status: 404 })
  }
}
