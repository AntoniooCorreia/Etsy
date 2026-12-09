import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { stripe, recordPaidSession } from '@/lib/stripe'
import { env } from '@/lib/env'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const body = await req.text()
  const signature = req.headers.get('stripe-signature') ?? ''
  let event: Stripe.Event
  try {
    event = stripe().webhooks.constructEvent(body, signature, env.stripeWebhookSecret())
  } catch (err) {
    return new NextResponse(`Assinatura inválida: ${(err as Error).message}`, { status: 400 })
  }
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    await recordPaidSession(event.data.object as Stripe.Checkout.Session)
  }
  return NextResponse.json({ received: true })
}
