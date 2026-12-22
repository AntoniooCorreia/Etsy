import { readStates, readTeam } from '@/app/admin/office/team-live'
import { currentAdmin } from '@/lib/session'
import { AGENTS, shownPresence } from '@/lib/team'
import { teamStream } from '@/lib/team-stream'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Estados do Muse, do Claude e do Gemini em tempo real, para o Office aberto. Só lê; só com a sessão do painel. */
export async function GET(req: Request) {
  if (!(await currentAdmin())) return Response.json({ error: 'Não autenticado' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
  const stream = teamStream({
    signal: req.signal,
    quick: async (now) => {
      const states = await readStates()
      // o estado mostrado também muda sozinho, quando expira
      const shown = AGENTS.map((a) => shownPresence(a, states.rows.find((r) => r.agent === a), now))
      return { key: JSON.stringify([shown, states.settings.paused, states.settings.agents]), states }
    },
    full: async (now, states) => (await readTeam(now, states)).team,
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no' },
  })
}
