import { NextResponse } from 'next/server'
import { db, FILES_BUCKET } from '@/lib/db'

export const runtime = 'nodejs'
const MAX_DOWNLOADS = 10

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new NextResponse('Link inválido', { status: 404 })

  const { data: order } = await db()
    .from('orders')
    .select('id, download_count, products(slug, file_path)')
    .eq('download_token', token)
    .maybeSingle()
  const product = (order?.products ?? null) as unknown as { slug: string; file_path: string | null } | null
  if (!order || !product?.file_path) return new NextResponse('Link inválido', { status: 404 })
  if (order.download_count >= MAX_DOWNLOADS) {
    return new NextResponse('Atingiste o limite de downloads deste link. Responde ao email do recibo e enviamos um novo.', { status: 429 })
  }

  const { data: signed, error } = await db()
    .storage.from(FILES_BUCKET)
    .createSignedUrl(product.file_path, 60, { download: `${product.slug}.xlsx` })
  if (error || !signed) return new NextResponse('Erro a preparar o download', { status: 500 })

  await db().from('orders').update({ download_count: order.download_count + 1 }).eq('id', order.id)
  return NextResponse.redirect(signed.signedUrl, 302)
}
