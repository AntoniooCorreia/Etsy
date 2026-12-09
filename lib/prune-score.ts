/**
 * Fórmula do gestor de limpeza.
 *
 * Pergunta que responde: "vale a pena pagar mais $0.20 para este anúncio ficar outros 4 meses?"
 *
 * 1. Ritmo de views (por dia): as views dos últimos 30 dias, quando já temos histórico;
 *    senão, a média de toda a vida do anúncio.
 * 2. Probabilidade de uma view virar venda, estimada com "encolhimento" para a média da loja
 *    (um anúncio com 40 views e 0 vendas não prova que nunca vende; um com 4000 e 0 vendas, sim):
 *      p = (vendas + 0.15 × favoritos + K × CR_loja) / (views + K)
 *    K = 300 views de "peso" da média da loja. Cada favorito conta como 0.15 de venda.
 * 3. Vendas esperadas nos próximos 4 meses: E = views_por_dia × 120 × p
 * 4. O que fica de cada venda depois das taxas do Etsy: m = preço × (1 − 6.5% − 3%) − $0.25 − $0.20
 *    (os $0.20 são a renovação automática que o Etsy cobra a cada venda)
 * 5. Receita esperada R = E × m. Rácio = R / mínimo exigido pelo nível de rigor.
 *    Pontuação 0–100 = 100 × rácio / (rácio + 1)  →  50 = exatamente no limite.
 *
 * Nível "só o que vende" (por defeito): fica quem vendeu nos últimos 12 meses; o resto sai.
 *
 * Outros níveis de rigor (receita mínima esperada em 4 meses para valer a pena ficar):
 *   económico   $0.20  (só paga a taxa de renovação)
 *   equilibrado $1.00
 *   agressivo   $3.00
 *
 * Decisão (só depois de protegidos):
 *   cortar  : pontuação < 50
 *   vigiar  : pontuação 50–70
 *   manter  : o resto
 * Protegidos (nunca cortados): menos de X dias de vida, venda no último ano, muitos favoritos,
 * ou marcados à mão.
 */

export type Level = 'interesse' | 'economico' | 'equilibrado' | 'agressivo'
export const LEVELS: Record<Level, { label: string; min: number; hint: string }> = {
  interesse: { label: 'Só o que vende', min: 1, hint: 'Fica só quem vendeu nos últimos 12 meses. O resto sai.' },
  economico: { label: 'Económico', min: 0.2, hint: 'Só corta o que nem paga os $0.20 da renovação.' },
  equilibrado: { label: 'Equilibrado', min: 1, hint: 'Corta o que não deve render pelo menos $1 em 4 meses.' },
  agressivo: { label: 'Agressivo', min: 3, hint: 'Fica só o que deve render $3+ em 4 meses.' },
}

export type PruneSettings = {
  mode: 'off' | 'report' | 'auto'
  level: Level
  minAgeDays: number        // anúncios mais novos nunca são cortados
  protectFavorites: number  // a partir de N favoritos fica protegido
  dailyCap: number          // máximo de alterações no Etsy por dia
  periodDays: number        // período de renovação do Etsy
  renewFee: number
}

export const DEFAULT_PRUNE: PruneSettings = {
  mode: 'auto',
  level: 'interesse',
  minAgeDays: 120,
  protectFavorites: 10,
  dailyCap: 2000, // na prática sem limite: corta todos os candidatos de cada dia
  periodDays: 120,
  renewFee: 0.2,
}

export type PruneInput = {
  listing_id: number
  price: number
  views: number
  favorers: number
  created_at: string | null
  sales: number
  sales_365: number
  last_sale_at: string | null
  views_30d: number | null
  protected: boolean
}

export type ShopBaseline = { cr: number }

export type PruneResult = {
  score: number
  expected_sales: number
  expected_revenue: number
  decision: 'cut' | 'watch' | 'keep' | 'protected' | 'new'
  reason: string
}

const DAY = 86_400_000
const K = 300
const FAV_WEIGHT = 0.15

/** Conversão média da loja (vendas / views), limitada a valores realistas. */
export function shopBaseline(rows: { views: number; sales: number }[]): ShopBaseline {
  const views = rows.reduce((s, r) => s + r.views, 0)
  const sales = rows.reduce((s, r) => s + r.sales, 0)
  const raw = views > 0 ? sales / views : 0.01
  return { cr: Math.min(0.05, Math.max(0.003, raw)) }
}

export function netPerSale(price: number) {
  return Math.max(0, price * (1 - 0.065 - 0.03) - 0.25 - 0.2)
}

export function scoreListing(x: PruneInput, base: ShopBaseline, s: PruneSettings, now = Date.now()): PruneResult {
  const ageDays = x.created_at ? Math.max(1, (now - new Date(x.created_at).getTime()) / DAY) : 9999
  const viewsPerDay = x.views_30d != null ? x.views_30d / 30 : x.views / Math.max(ageDays, 30)
  const p = (x.sales + FAV_WEIGHT * x.favorers + K * base.cr) / (x.views + K)
  const expected_sales = viewsPerDay * s.periodDays * p
  const expected_revenue = expected_sales * netPerSale(x.price)
  const min = LEVELS[s.level]?.min ?? 1
  const ratio = expected_revenue / min
  const score = Math.round((100 * ratio) / (ratio + 1))
  const r = (v: number, d = 2) => Number(v.toFixed(d))
  const out = { score, expected_sales: r(expected_sales, 3), expected_revenue: r(expected_revenue) }

  const vpd = viewsPerDay < 1 ? viewsPerDay.toFixed(2) : viewsPerDay.toFixed(1)
  const facts = `${x.views} views (${vpd}/dia), ${x.sales} vendas, ${x.favorers} favoritos`

  const soldRecently = !!x.last_sale_at && now - new Date(x.last_sale_at).getTime() < 365 * DAY
  if (x.protected) return { ...out, decision: 'protected', reason: 'Protegido à mão.' }
  if (ageDays < s.minAgeDays) return { ...out, decision: 'new', reason: `Só tem ${Math.floor(ageDays)} dias: ainda a ganhar tração (mínimo ${s.minAgeDays}).` }

  // Regra "só o que vende": a única prova de interesse é uma venda nos últimos 12 meses.
  // (Testado no histórico da loja: sem venda num ano, um anúncio rende depois ~$0.65/ano, menos que as renovações.)
  if (s.level === 'interesse') {
    if (soldRecently) return { ...out, decision: 'keep', reason: `Vendeu ${x.sales_365}× nos últimos 12 meses (última: ${x.last_sale_at?.slice(0, 10)}).` }
    return {
      ...out,
      decision: 'cut',
      reason: x.sales
        ? `Sem vendas há mais de 12 meses (${x.sales} vendas no total, última: ${x.last_sale_at?.slice(0, 10)}). ${facts}.`
        : `Nunca vendeu. ${facts}.`,
    }
  }
  if (soldRecently) return { ...out, decision: 'protected', reason: `Vendeu no último ano (${x.sales_365} vendas em 12 meses).` }
  if (x.favorers >= s.protectFavorites) return { ...out, decision: 'protected', reason: `${x.favorers} favoritos: há procura.` }

  const money = `espera-se ${expected_sales < 0.1 ? expected_sales.toFixed(3) : expected_sales.toFixed(2)} vendas ($${expected_revenue.toFixed(2)}) em 4 meses; o mínimo é $${min.toFixed(2)}`
  if (score < 50) return { ...out, decision: 'cut', reason: `${facts}: ${money}.` }
  if (score < 70) return { ...out, decision: 'watch', reason: `${facts}: no limite, ${money}.` }
  return { ...out, decision: 'keep', reason: `${facts}: paga a renovação (${money}).` }
}
