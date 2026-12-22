import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth'
import { runAutopilot } from '@/lib/autopilot'
import { refreshLive } from '@/lib/kpis-live'
import { checkSales, runPruner } from '@/lib/pruner'

export const runtime = 'nodejs'
export const maxDuration = 300

const safe = async <T,>(fn: () => Promise<T>) => {
  try {
    return await fn()
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * 1. Envia os anúncios prontos como RASCUNHO e sincroniza estados. Nunca publica.
 * 2. Gestor de limpeza: uma vez por dia (06:00) analisa a loja e desliga a renovação de tudo o que não compensa.
 */
export async function GET(req: Request) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  // ?check=1 → só testa o acesso às vendas e recalcula (sem tocar em anúncios)
  if (new URL(req.url).searchParams.get('check') === '1') return NextResponse.json(await safe(checkSales))
  // ?sync=1 → só lê o Etsy (anúncios, vendas, views) para o painel; não envia rascunhos, não publica, não corta
  // (com o modo da limpeza em 'off'). É o que o cron diário do Vercel chama.
  // Também põe em dia as encomendas e o livro do Etsy Payments, para a reconciliação não depender de alguém abrir o quadro.
  if (new URL(req.url).searchParams.get('sync') === '1') {
    const sync = await safe(() => runPruner())
    const contas = await safe(() => refreshLive(['orders', 'ledger']))
    return NextResponse.json({ ...sync, contas })
  }
  // ?cutall=1 → mesmo que o botão "Cortar todos agora"
  if (new URL(req.url).searchParams.get('cutall') === '1') return NextResponse.json(await safe(() => runPruner({ cutAll: true })))
  const autopilot = await safe(runAutopilot)
  const pruner = await safe(() => runPruner())
  return NextResponse.json({ autopilot, pruner })
}

export const POST = GET
