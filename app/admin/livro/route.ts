import { etsyFetch, etsyShopId } from '@/lib/etsy'
import { currentAdmin } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * TEMPORÁRIO (reverter depois de lido): leitura única do livro de movimentos do Etsy Payments desde 23/11/2026,
 * para reconciliar dezembro. Só GET ao Etsy, não escreve nada. Só abre com a sessão do painel.
 * Os movimentos vão para os registos da Vercel, sem nomes, moradas nem emails de compradores.
 */
const FROM = Date.UTC(2026, 10, 23) / 1000

const DEC = Date.UTC(2026, 11, 1) / 1000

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
    const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 19)
    const dec = entries.filter((e) => e.created_timestamp >= DEC)
    const before = entries.filter((e) => e.created_timestamp < DEC).at(-1)
    const last = entries.at(-1)
    if (!before || !last) throw new Error('Sem movimento anterior a dezembro')
    // por tipo e sinal: n, soma em cêntimos, primeira e última data, e valor×quantidade para conferir
    const groups = new Map<string, Entry[]>()
    for (const e of dec) {
      const k = `${e.ledger_type} ${e.amount < 0 ? 'débito' : 'crédito'}`
      groups.set(k, [...(groups.get(k) ?? []), e])
    }
    const sum = (l: Entry[]) => l.reduce((t, e) => t + e.amount, 0)
    const categorias = [...groups].map(([k, l]) => {
      const by = new Map<number, number>()
      for (const e of l) by.set(e.amount, (by.get(e.amount) ?? 0) + 1)
      return `${k}|n=${l.length}|soma=${sum(l)}|${day(l[0].created_timestamp)}|${day(l.at(-1)!.created_timestamp)}|${[...by].map(([v, n]) => `${v}x${n}`).join(' ')}`
    })
    const abertura = `seq ${before.sequence_number} ${day(before.created_timestamp)} ${before.ledger_type} saldo=${before.balance}`
    const fecho = `seq ${last.sequence_number} ${day(last.created_timestamp)} ${last.ledger_type} saldo=${last.balance}`
    const prova = { abertura: before.balance, creditos: sum(dec.filter((e) => e.amount > 0)), debitos: sum(dec.filter((e) => e.amount < 0)), fecho: last.balance, certo: before.balance + sum(dec) === last.balance }
    const pick = (types: string[], l: Entry[]) => l.filter((e) => types.includes(e.ledger_type ?? '')).map((e) => [e.sequence_number, day(e.created_timestamp), e.ledger_type, e.amount, e.balance, e.reference_id].join('|'))
    const known = ['listing', 'auto_renew_expired', 'renew_sold_auto', 'vat_seller_services', 'prolist', 'transaction', 'PAYMENT_GROSS', 'PAYMENT_PROCESSING_FEE', 'vat_on_processing_fees', 'sales_tax', 'vat_tax_ep']
    const orders = receipts.filter((r) => (r.created_timestamp ?? 0) >= DEC).map((r) => [r.receipt_id, ...MONEY.map((k) => (r[k] ? `${r[k].amount}/${r[k].divisor}${r[k].currency_code}` : '?'))].join('|'))
    // cada registo com menos de 1600 caracteres: os mais longos aparecem cortados a quem os lê
    const log = (name: string, lines: string[]) => {
      const parts: string[] = ['']
      for (const l of lines) {
        if (parts[parts.length - 1].length + l.length > 1500) parts.push('')
        parts[parts.length - 1] += `${l}\n`
      }
      parts.forEach((p, i) => console.info(`livro2 ${name} ${i + 1}/${parts.length}\n${p}`))
    }
    log('resumo', [`lido ${day(now)}; ${entries.length} movimentos (${dec.length} em dezembro), ${broken} quebras`, `abertura ${abertura}`, `fecho ${fecho}`, JSON.stringify(prova)])
    log('categorias', categorias)
    log('vendas', pick(['PAYMENT_GROSS', 'PAYMENT_PROCESSING_FEE', 'transaction', 'vat_on_processing_fees', 'sales_tax', 'vat_tax_ep'], dec))
    log('outros', [...pick(['prolist'], dec), ...entries.filter((e) => !known.includes(e.ledger_type ?? '')).map((e) => [e.sequence_number, day(e.created_timestamp), e.ledger_type, e.amount, e.balance, e.description].join('|'))])
    log('encomendas', [MONEY.join('|'), ...orders])
    return Response.json({ ok: 'Leitura feita. Podes fechar esta página.', movimentos: entries.length, dezembro: dec.length, abertura, fecho, prova, categorias, quebras: broken }, { headers })
  } catch (e) {
    console.error('livro: leitura falhou', e)
    return Response.json({ error: 'A leitura falhou. O Claude vê o motivo nos registos.' }, { status: 500, headers })
  }
}
