import Link from 'next/link'
import { stripe, recordPaidSession } from '@/lib/stripe'

export const dynamic = 'force-dynamic'

export default async function ThankYou({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id } = await searchParams
  if (!session_id || !session_id.startsWith('cs_')) {
    return <p className="empty">Order not found.</p>
  }

  let token: string | null = null
  try {
    const session = await stripe().checkout.sessions.retrieve(session_id)
    // o webhook normalmente já criou a encomenda; isto garante que existe mesmo que o webhook se atrase
    const order = await recordPaidSession(session)
    token = order?.download_token ?? null
  } catch {
    token = null
  }

  if (!token) {
    return (
      <section className="hero">
        <h1>Payment is being confirmed…</h1>
        <p>Refresh this page in a few seconds. If it does not work, reply to the Stripe receipt email and we will send you the file.</p>
      </section>
    )
  }

  return (
    <section className="hero">
      <h1>Thank you! 🎉</h1>
      <p>Your template is ready. Save this page: the link works for up to 10 downloads.</p>
      <div style={{ marginTop: 28, maxWidth: 360 }}>
        <a className="btn" href={`/api/download/${token}`}>Download the file (.xlsx)</a>
      </div>
      <p style={{ marginTop: 24, fontSize: 14 }}>
        Using Google Sheets? Open <a href="https://sheets.google.com" target="_blank" rel="noreferrer">Google Sheets</a> → File → Import → Upload.
      </p>
      <p style={{ marginTop: 24 }}><Link href="/loja">← Back to the store</Link></p>
    </section>
  )
}
