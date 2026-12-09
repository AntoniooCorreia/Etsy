import { NextResponse } from 'next/server'
import { db, type Product } from '@/lib/db'
import { stripe } from '@/lib/stripe'
import { env } from '@/lib/env'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const form = await req.formData()
  const slug = String(form.get('slug') ?? '')
  const consent = form.get('consent') === 'yes'
  if (!consent) {
    return NextResponse.redirect(new URL(`/loja/p/${slug}?erro=consentimento`, env.siteUrl()), 303)
  }
  const { data } = await db().from('products').select('*').eq('slug', slug).eq('status', 'published').maybeSingle()
  if (!data) return new NextResponse('Produto não encontrado', { status: 404 })
  const product = data as Product

  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    line_items: [{
      quantity: 1,
      price_data: {
        currency: product.currency,
        unit_amount: product.price_cents,
        product_data: {
          name: product.title.slice(0, 250),
          description: 'Download digital (Excel / Google Sheets)',
        },
      },
    }],
    metadata: { product_id: product.id, consent_immediate_delivery: 'yes' },
    success_url: `${env.siteUrl()}/loja/obrigado?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.siteUrl()}/loja/p/${product.slug}`,
  })
  return NextResponse.redirect(session.url!, 303)
}
