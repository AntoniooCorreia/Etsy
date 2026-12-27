/**
 * Guarda da limpeza: um anúncio com encomenda pendente nunca é cortado, seja qual for o nível ou o modo.
 *
 * Mensagens: a API do Etsy (v3) não dá acesso às conversas com clientes, por isso esta guarda só vê encomendas.
 * Um anúncio com mensagem por responder protege-se à mão no painel ("Proteger").
 */

type Receipt = {
  receipt_id: number
  status?: string
  transactions?: { listing_id: number | null }[]
}

/** Estados em que a encomenda já não espera nada. Qualquer outro, mesmo desconhecido, conta como pendente. */
const SETTLED = new Set(['completed', 'canceled', 'fully refunded'])
export const isPending = (r: Receipt) => !SETTLED.has((r.status ?? '').toLowerCase())

/**
 * Anúncios com encomendas por pagar ou por entregar.
 * Lança erro se a leitura falhar ou vier incompleta: quem chama não corta sem esta resposta.
 */
export async function pendingListings(get: (path: string) => Promise<unknown>, shopId: number): Promise<Set<number>> {
  const ids = new Set<number>()
  for (const filter of ['was_shipped=false', 'was_paid=false']) {
    for (let offset = 0; ; offset += 100) {
      const page = (await get(`/application/shops/${shopId}/receipts?was_canceled=false&${filter}&limit=100&offset=${offset}`)) as { count: number; results: Receipt[] }
      if (!Array.isArray(page?.results) || !Number.isFinite(page.count)) throw new Error('Resposta do Etsy sem encomendas')
      for (const r of page.results.filter(isPending)) {
        if (!Array.isArray(r.transactions)) throw new Error(`Encomenda ${r.receipt_id} sem artigos`)
        for (const t of r.transactions) if (t.listing_id) ids.add(t.listing_id)
      }
      if (offset + 100 >= page.count) break
      if (!page.results.length) throw new Error('Lista de encomendas incompleta')
    }
  }
  return ids
}

type Cut = { decision: string | null; auto_renew: boolean; cut_by_us: boolean; action_at: string | null }

/**
 * Anúncios que contam para a poupança, cada um uma só vez: os que a regra manda cortar (já desligados ou não)
 * e os desligados à mão no painel. "A cortar" e "Já cortados" sobrepõem-se, por isso não se somam.
 * Um anúncio que nasceu com a renovação desligada, sem ninguém a cortar, não conta.
 */
export const savedListings = <T extends Cut>(rows: T[]) =>
  rows.filter((r) => r.decision === 'cut' || (!r.auto_renew && (r.cut_by_us || r.action_at !== null)))
