import { after } from 'next/server'
import { getLive, refreshLive } from '@/lib/kpis-live'
import type { Live, LiveSame } from '@/lib/kpis-live-shared'
import { currentAdmin } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * KPIs ao vivo para o quadro do Office. Responde com o que está na BD e, se alguma fonte já estiver na hora,
 * vai ao Etsy depois de responder. ?v=<versão que o painel já tem> devolve só as horas das leituras se nada mudou.
 */
export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!(await currentAdmin())) return Response.json({ error: 'Não autenticado' }, { status: 401, headers })
  const q = new URL(req.url).searchParams
  try {
    const { live, due } = await getLive(q.get('fresco') === '1')
    if (due) after(() => refreshLive().catch((e) => console.error('kpis ao vivo: leitura falhou', e)))
    const body: Live | LiveSame = q.get('v') === live.v ? { same: true, v: live.v, now: new Date().toISOString(), sources: live.sources, quota: live.quota } : { ...live, now: new Date().toISOString() }
    return Response.json(body, { headers })
  } catch (e) {
    console.error('kpis ao vivo: não consegui ler a BD', e)
    return Response.json({ error: 'Não consegui ler os KPIs na base de dados.' }, { status: 500, headers })
  }
}
