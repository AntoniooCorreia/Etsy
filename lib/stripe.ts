import Stripe from 'stripe'
import { env } from './env'
import { db } from './db'

let client: Stripe | null = null
export const stripe = () => (client ??= new Stripe(env.stripeSecret()))

/** Cria (ou devolve) a encomenda de uma sessão de checkout paga. Idempotente. */
export async function recordPaidSession(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return null
  const productId = session.metadata?.product_id
  if (!productId) throw new Error('Sessão sem product_id')
  const { data, error } = await db()
    .from('orders')
    .upsert(
      {
        product_id: productId,
        stripe_session_id: session.id,
        email: session.customer_details?.email ?? null,
        amount_cents: session.amount_total ?? 0,
        currency: session.currency ?? 'eur',
      },
      { onConflict: 'stripe_session_id', ignoreDuplicates: false },
    )
    .select('download_token, product_id')
    .single()
  if (error) throw error
  return data as { download_token: string; product_id: string }
}
