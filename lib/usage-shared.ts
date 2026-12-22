/**
 * Uso das subscrições e dos contadores da app (sala Usage do Office). Sem acesso a dados: serve o servidor, o browser e os testes.
 * Regra: nenhum número sem fonte e data. O que não tem registo aparece como "sem registo"; o que é calculado diz que é derivado.
 */

export const USAGE_PROVIDERS = ['muse', 'claude', 'antigravity_gemini', 'antigravity_outros'] as const
export type UsageProvider = (typeof USAGE_PROVIDERS)[number]
export const PROVIDER_LABEL: Record<UsageProvider, string> = {
  muse: 'Muse',
  claude: 'Claude',
  antigravity_gemini: 'Gemini (Antigravity)',
  antigravity_outros: 'Claude/GPT no Antigravity',
}

export const PERIODS = ['5h', 'diario', 'semanal'] as const
export type UsagePeriod = (typeof PERIODS)[number] | 'sem_periodo'
export const PERIOD_LABEL: Record<UsagePeriod, string> = { '5h': 'Janela de 5 horas', diario: 'Diário', semanal: 'Semanal', sem_periodo: 'Período não indicado' }
export const PERIOD_SHORT: Record<UsagePeriod, string> = { '5h': '5 h', diario: 'Dia', semanal: 'Semana', sem_periodo: 'Sem período' }

export type Measure = 'usado' | 'restante' | 'indefinido' | 'anulado'

/** Última linha de shop.usage_records para um fornecedor e período. */
export type UsageRecord = {
  id: number
  provider: UsageProvider
  period: UsagePeriod
  measure: Measure
  pct: number | null
  resets_at: string | null
  observed_at: string
  source: string
  note: string | null
  recorded_by: 'muse' | 'antonio'
  created_at: string
}

const HOUR = 3600e3
export const PERIOD_MS: Partial<Record<UsagePeriod, number>> = { '5h': 5 * HOUR, diario: 24 * HOUR, semanal: 7 * 24 * HOUR }
/** Idade a partir da qual um registo manual já não diz o uso de agora. */
export const STALE_HOURS: Record<UsagePeriod, number> = { '5h': 2, diario: 12, semanal: 48, sem_periodo: 24 }

export type UsageCell =
  | { state: 'sem_registo'; period: UsagePeriod }
  | {
      state: 'manual'
      period: UsagePeriod
      record: UsageRecord & { pct: number }
      /** 100 − o número registado; null quando não se sabe se o registo é usado ou restante */
      derived: { label: 'usado' | 'restante'; pct: number } | null
      /** percentagem usada, para a barra (null quando não se sabe) */
      used: number | null
      /** porque está desatualizado; null = ainda atual */
      stale: string | null
    }

export const round2 = (n: number) => Math.round(n * 100) / 100

export function usageCell(period: UsagePeriod, r: UsageRecord | undefined, now: Date): UsageCell {
  if (!r || r.measure === 'anulado' || r.pct === null) return { state: 'sem_registo', period }
  const pct = Number(r.pct)
  const derived = r.measure === 'usado' ? { label: 'restante' as const, pct: round2(100 - pct) } : r.measure === 'restante' ? { label: 'usado' as const, pct: round2(100 - pct) } : null
  const age = now.getTime() - Date.parse(r.observed_at)
  const stale =
    r.resets_at && Date.parse(r.resets_at) <= now.getTime()
      ? 'a janela já renovou depois deste registo'
      : age > STALE_HOURS[period] * HOUR
        ? `visto há mais de ${STALE_HOURS[period]} h`
        : null
  return { state: 'manual', period, record: { ...r, pct }, derived, used: r.measure === 'usado' ? pct : (derived?.pct ?? null), stale }
}

/** Contador automático: chamadas desta app à API do Gemini. Não é a quota do Antigravity. */
export type ApiUsage = { day: number; dayCap: number; last5h: number; last7d: number; readAt: string }

/** Um quadro por pessoa: as mesmas linhas no Office (2D, 3D e cartão). */
export type BoardRow = { key: string; label: string; cells: { period: UsagePeriod; text: string; stale: boolean; empty: boolean }[] }
export type UsageBoard = { rows: BoardRow[]; api: ApiUsage | null }

export const pctText = (n: number) => `${n.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}%`
export const measureText = (r: { measure: Measure; pct: number }) => (r.measure === 'indefinido' ? pctText(r.pct) : `${pctText(r.pct)} ${r.measure}`)

export function cellsFor(records: UsageRecord[], provider: UsageProvider, now: Date): UsageCell[] {
  const periods: UsagePeriod[] = provider === 'antigravity_outros' ? ['sem_periodo'] : [...PERIODS]
  return periods.map((p) => usageCell(p, records.find((r) => r.provider === provider && r.period === p), now))
}

export function usageBoard(records: UsageRecord[], api: ApiUsage | null, now: Date): UsageBoard {
  return {
    api,
    rows: USAGE_PROVIDERS.map((p) => ({
      key: p,
      label: PROVIDER_LABEL[p],
      cells: cellsFor(records, p, now).map((c) =>
        c.state === 'sem_registo' ? { period: c.period, text: 'sem registo', stale: false, empty: true } : { period: c.period, text: measureText(c.record), stale: !!c.stale, empty: false },
      ),
    })),
  }
}

/* ---------------- horas de Lisboa nos formulários ---------------- */

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
/** Hora local de Lisboa para <input type="datetime-local">. */
export function toLisbonInput(d: Date): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`
}
/** Contrário de toLisbonInput; null se a hora não existir (formato errado, 31/02 ou a hora que salta em março). */
export function fromLisbonInput(s: string): Date | null {
  const m = LOCAL.exec(s)
  if (!m) return null
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  // Lisboa está em UTC+0 ou UTC+1
  for (const h of [0, 1]) {
    const d = new Date(utc - h * HOUR)
    if (toLisbonInput(d) === s) return d
  }
  return null
}

/* ---------------- validação do registo manual ---------------- */

export type NewRecord = Pick<UsageRecord, 'provider' | 'period' | 'measure' | 'pct' | 'resets_at' | 'observed_at' | 'source' | 'note'>
type Parsed = { ok: true; record: NewRecord } | { ok: false; error: string }
const SLACK = 5 * 60e3

export function parseUsageForm(get: (k: string) => string, now: Date): Parsed {
  const no = (error: string): Parsed => ({ ok: false, error })
  const clean = (k: string) => get(k).normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()
  const provider = clean('fornecedor') as UsageProvider
  const period = clean('periodo') as UsagePeriod
  const measure = clean('medida') as Measure
  if (!USAGE_PROVIDERS.includes(provider)) return no('Fornecedor desconhecido.')
  const allowed: UsagePeriod[] = provider === 'antigravity_outros' ? ['sem_periodo'] : [...PERIODS]
  if (!allowed.includes(period)) return no('Esse período não existe para este fornecedor.')
  // "indefinido" só onde não se sabe o período; nos outros o número tem de dizer se é usado ou restante
  const measures: Measure[] = period === 'sem_periodo' ? ['usado', 'restante', 'indefinido', 'anulado'] : ['usado', 'restante', 'anulado']
  if (!measures.includes(measure)) return no('Diz se a percentagem é usada ou restante.')

  const source = clean('fonte')
  if (source.length < 2 || source.length > 200) return no('Escreve a fonte do número (2 a 200 caracteres).')
  const note = clean('nota')
  if (note.length > 300) return no('A nota vai até 300 caracteres.')
  const observed = fromLisbonInput(clean('visto_em'))
  if (!observed) return no('Indica a data e hora em que viste o número.')
  if (observed.getTime() > now.getTime() + SLACK) return no('A hora em que viste o número não pode estar no futuro.')

  const base = { provider, period, measure, observed_at: observed.toISOString(), source, note: note || null }
  if (measure === 'anulado') return { ok: true, record: { ...base, pct: null, resets_at: null } }

  const raw = clean('percentagem').replace(',', '.')
  const pct = /^\d{1,3}(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN
  if (!(pct >= 0 && pct <= 100)) return no('A percentagem vai de 0 a 100, com duas casas decimais no máximo.')
  let resets: Date | null = null
  if (clean('renova_em')) {
    resets = fromLisbonInput(clean('renova_em'))
    if (!resets) return no('A hora de renovação não é válida.')
    if (resets <= observed) return no('A renovação tem de ser depois da hora em que viste o número.')
    const max = PERIOD_MS[period]
    if (max && resets.getTime() - observed.getTime() > max + SLACK) return no(`A renovação fica fora do período (${PERIOD_LABEL[period].toLowerCase()}).`)
  }
  return { ok: true, record: { ...base, pct, resets_at: resets?.toISOString() ?? null } }
}
