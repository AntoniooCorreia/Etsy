import { NextResponse } from 'next/server'
import { buildDeliveryPdf } from '@/lib/delivery-pdf'
import { deliveryOf, displayName, fetchDriveFile, getListing } from '@/lib/listings'

export const runtime = 'nodejs'

/** Pré-visualização do PDF que o comprador vai receber (protegido pelo proxy). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const l = await getListing(id)
  if (!l) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })

  let pdf: ArrayBuffer | Uint8Array
  const delivery = deliveryOf(l)
  if (l.delivery_drive_id) {
    pdf = (await fetchDriveFile(l.delivery_drive_id)).bytes
  } else if (delivery?.items.length) {
    pdf = await buildDeliveryPdf({ productName: displayName(l), ...delivery })
  } else {
    return NextResponse.json({ error: 'Sem ficheiros de entrega' }, { status: 400 })
  }
  return new NextResponse(pdf as BodyInit, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${l.slug}-download.pdf"` },
  })
}
