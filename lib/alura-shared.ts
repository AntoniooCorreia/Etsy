/** Usage do Alura (sala Usage do Office). Sem acesso a dados: serve o servidor, o browser e os testes. */

export const ALURA_PLANS = ['free', 'basic', 'growth', 'professional'] as const
export type AluraPlan = (typeof ALURA_PLANS)[number]
export const ALURA_PLAN_LABEL: Record<AluraPlan, string> = { free: 'Free', basic: 'Basic', growth: 'Growth', professional: 'Professional' }

/** automatico = lido agora pela API do Alura; conector = lido por um agente no conector; verificado = visto no site por uma pessoa. */
export type AluraMethod = 'automatico' | 'conector' | 'verificado'
export const ALURA_METHOD_LABEL: Record<AluraMethod, string> = { automatico: 'Automático', conector: 'Último valor lido', verificado: 'Último valor verificado' }

export type AluraReading = {
  plan: AluraPlan
  allowance: number
  used: number
  workspace: string | null
  /** renovação da subscrição, AAAA-MM-DD */
  renews_on: string | null
  method: AluraMethod
  observed_at: string
  source: string
}

/** Um campo que pode vir de uma leitura mais antiga do que a dos créditos, com a hora e a fonte dela. */
export type AluraField = { value: string; observed_at: string; source: string }
export type AluraUsage = { reading: AluraReading; workspace: AluraField | null; renewal: AluraField | null }

/** Junta leituras (da mais recente para a mais antiga): os créditos vêm da primeira, o resto da última que o disse. */
export function aluraUsage(readings: AluraReading[]): AluraUsage | null {
  const reading = readings[0]
  if (!reading) return null
  const field = (k: 'workspace' | 'renews_on'): AluraField | null => {
    const r = readings.find((x) => x[k])
    return r ? { value: r[k]!, observed_at: r.observed_at, source: r.source } : null
  }
  return { reading, workspace: field('workspace'), renewal: field('renews_on') }
}

/** Os créditos da API repõem-se no fim do mês civil em UTC, não no dia da renovação (docs.alura.io, Credits and limits). */
export function aluraCreditsReset(observedAt: string): string {
  const d = new Date(observedAt)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString()
}

export type AluraCredits =
  | { state: 'aguardar'; resetAt: string }
  | { state: 'ok'; used: number; remaining: number; allowance: number; usedPct: number; resetAt: string }

/** Depois da reposição o valor antigo deixa de ser o atual. */
export function aluraCredits(r: AluraReading, nowMs: number): AluraCredits {
  const resetAt = aluraCreditsReset(r.observed_at)
  if (nowMs >= Date.parse(resetAt)) return { state: 'aguardar', resetAt }
  return { state: 'ok', used: r.used, remaining: Math.max(0, r.allowance - r.used), allowance: r.allowance, usedPct: Math.min(100, (r.used / r.allowance) * 100), resetAt }
}

/** 2000 → 2.000 (o pt-PT do Intl não separa os milhares com quatro algarismos). */
export const creditsText = (n: number) => n.toLocaleString('pt-PT', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions).replace(/\s/g, '.')
export const dayText = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/** Dias de calendário até uma data, contados em Lisboa. */
export function daysUntil(day: string, nowMs: number): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(nowMs))
  return Math.round((Date.parse(day) - Date.parse(today)) / 864e5)
}
export function renewalText(day: string, nowMs: number): string {
  const n = daysUntil(day, nowMs)
  if (n < 0) return `${dayText(day)} (já passou, a aguardar leitura)`
  return `${dayText(day)} (${n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`})`
}

/** Linha do quadro da parede (2D e 3D). */
export type AluraBoardRow = { plan: string; credits: string; meta: string; empty: boolean }
export function aluraBoardRow(a: AluraUsage | null, now: Date): AluraBoardRow {
  if (!a) return { plan: '', credits: 'a aguardar leitura', meta: '', empty: true }
  const c = aluraCredits(a.reading, now.getTime())
  const when = new Date(a.reading.observed_at).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })
  return {
    plan: ALURA_PLAN_LABEL[a.reading.plan],
    credits: c.state === 'ok' ? `${creditsText(c.used)}/${creditsText(c.allowance)} usados` : 'a aguardar leitura',
    meta: `${a.reading.method === 'verificado' ? 'verificado' : 'lido'} ${when}`,
    empty: c.state !== 'ok',
  }
}
