import Link from 'next/link'
import { readUsageSnapshot } from '@/lib/usage'
import { Flash } from '../../ui'
import { UsageRoomLive } from './room-live'
import './usage.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Usage' }

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const initial = await readUsageSnapshot({ includeHistory: true })

  return (
    <>
      <div className="crumbs">
        <Link href="/admin/office">Office</Link> / Usage
      </div>
      <div className="page-head">
        <div>
          <h1>Usage</h1>
          <p>Usado e restante separados nas janelas reais de cada agente (e contador diário automático da API Gemini da app), mais o plano e os créditos do Alura, com relógio ao segundo sem gastar créditos de IA. Horas de Lisboa.</p>
        </div>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      <UsageRoomLive initial={initial} />
    </>
  )
}
