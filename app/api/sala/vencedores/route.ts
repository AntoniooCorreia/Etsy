import { after } from 'next/server'
import { agentFromRequest, touchPresence } from '@/lib/team'
import { getLive, refreshLive } from '@/lib/kpis-live'
import { handleWinner } from '@/lib/winners'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Vencedores apontados e a prova de cada um, como no quadro do Office. Qualquer agente com token pode ler. */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return Response.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  try {
    const [{ live, due }] = await Promise.all([getLive(), touchPresence(agent)])
    // como no painel: responde já e, se alguma fonte estiver na hora, lê o Etsy a seguir (sempre um só leitor)
    if (due) after(() => refreshLive().catch((e) => console.error('kpis ao vivo: leitura falhou', e)))
    return Response.json({ vencedores: live.winners, copia_vendas: live.salesCopyAt, fontes: live.sources })
  } catch (e) {
    console.error('sala vencedores: leitura falhou', e)
    return Response.json({ error: 'Não consegui ler os vencedores.' }, { status: 500 })
  }
}

/** {"anuncio": 4641500411 | "https://www.etsy.com/listing/…", "vencedor": true|false, "nota": "…"} */
export const POST = (req: Request) => handleWinner(req)
