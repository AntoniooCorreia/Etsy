import { etsyFetch, etsyShopId } from '@/lib/etsy'
import { currentAdmin } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * TEMPORÁRIO (reverter depois de lido): leitura única do livro de movimentos do Etsy Payments desde 28/11/2026,
 * para reconciliar dezembro. Só GET ao Etsy, não escreve nada. Só abre com a sessão do painel.
 * Os movimentos vão para os registos da Vercel, sem nomes, moradas nem emails de compradores.
 */
const FROM = Date.UTC(2026, 10, 28) / 1000

type Money = { amount: number; divisor: number; currency_code: string }
type Entry = { sequence_number: number; amount: number; balance: number; currency: string; created_timestamp: number; ledger_type?: string; description?: string; reference_type?: string; reference_id?: string | number | null }
type Receipt = { receipt_id: number; status?: string; created_timestamp?: number } & Partial<Record<(typeof MONEY)[number], Money>>
const MONEY = ['total_price', 'discount_amt', 'subtotal', 'total_shipping_cost', 'total_tax_cost', 'total_vat_cost', 'gift_wrap_price', 'grandtotal'] as const

async function all<T>(path: string) {
  const out: T[] = []
  for (let offset = 0; ; offset += 100) {
    const p = (await etsyFetch(`${path}&limit=100&offset=${offset}`)) as { count: number; results: T[] }
    out.push(...p.results)
    if (!p.results.length || offset + 100 >= p.count) {
      if (out.length !== p.count) throw new Error(`Leitura incompleta: ${out.length} de ${p.count}`)
      return out
    }
  }
}

export async function GET() {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!(await currentAdmin())) return Response.json({ error: 'Entra primeiro no painel e abre este link outra vez.' }, { status: 401, headers })
  try {
    const shop = await etsyShopId()
    const now = Math.floor(Date.now() / 1000)
    const entries = await all<Entry>(`/application/shops/${shop}/payment-account/ledger-entries?min_created=${FROM}&max_created=${now}`)
    const receipts = await all<Receipt>(`/application/shops/${shop}/receipts?min_created=${FROM}&max_created=${now}`)
    entries.sort((a, b) => a.sequence_number - b.sequence_number)
    const broken = entries.filter((e, i) => i > 0 && entries[i - 1].balance + e.amount !== e.balance).length
    // seq|hora|tipo|cêntimos|saldo|moeda|descrição|referência
    const lines = entries.map((e) => [e.sequence_number, e.created_timestamp, e.ledger_type, e.amount, e.balance, e.currency, e.description, e.reference_type, e.reference_id].join('|'))
    const orders = receipts.map((r) => [r.receipt_id, r.created_timestamp, r.status, ...MONEY.map((k) => (r[k] ? `${k}=${r[k].amount}/${r[k].divisor}${r[k].currency_code}` : `${k}=?`))].join('|'))
    console.info(`livro resumo: ${entries.length} movimentos, ${receipts.length} encomendas, ${broken} quebras no saldo, lido ${new Date(now * 1000).toISOString()}`)
    for (let i = 0; i < lines.length; i += 40) console.info(`livro parte ${i / 40 + 1}/${Math.ceil(lines.length / 40)}\n${lines.slice(i, i + 40).join('\n')}`)
    console.info(`livro encomendas\n${orders.join('\n')}`)
    return Response.json({ ok: 'Leitura feita. Podes fechar esta página.', movimentos: entries.length, encomendas: receipts.length, saldo: entries.at(-1)?.balance, quebras: broken }, { headers })
  } catch (e) {
    console.error('livro: leitura falhou', e)
    return Response.json({ error: 'A leitura falhou. O Claude vê o motivo nos registos.' }, { status: 500, headers })
  }
}
