/**
 * Uso das subscrições e dos contadores da app (sala Usage do Office). Sem acesso a dados: serve o servidor, o browser e os testes.
 * Regra: nenhum número sem fonte e data. Sem leitura atual aparece «a aguardar leitura»; o que é calculado diz que é derivado.
 */

import { aluraBoardRow, type AluraBoardRow, type AluraUsage } from './alura-shared'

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

/** Só janelas reais por fornecedor (sem células diárias vazias). */
export const PROVIDER_PERIODS: Record<UsageProvider, readonly UsagePeriod[]> = {
  muse: ['semanal'],
  claude: ['5h', 'semanal'],
  antigravity_gemini: ['5h', 'semanal'],
  antigravity_outros: ['5h', 'semanal'],
}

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
  | {
      state: 'aguardar'
      period: UsagePeriod
      /** Quando a janela já renovou: guarda a última leitura anterior apenas como referência (nunca como valor atual). */
      lastRecord?: UsageRecord & { pct: number }
    }
  | {
      state: 'manual'
      period: UsagePeriod
      record: UsageRecord & { pct: number }
      /** 100 − o número registado; null quando não se sabe se o registo é usado ou restante */
      derived: { label: 'usado' | 'restante'; pct: number } | null
      /** percentagem usada, para a barra (null quando não se sabe) */
      used: number | null
      /** true quando passou mais do que STALE_HOURS dentro da janela (mantém o valor com idade ao segundo) */
      old: boolean
    }

export const round2 = (n: number) => Math.round(n * 100) / 100

export function usageCell(period: UsagePeriod, r: UsageRecord | undefined, now: Date): UsageCell {
  if (!r || r.measure === 'anulado' || r.pct === null) return { state: 'aguardar', period }
  const pct = Number(r.pct)
  const record = { ...r, pct }
  if (r.resets_at && Date.parse(r.resets_at) <= now.getTime()) {
    return { state: 'aguardar', period, lastRecord: record }
  }
  const derived = r.measure === 'usado' ? { label: 'restante' as const, pct: round2(100 - pct) } : r.measure === 'restante' ? { label: 'usado' as const, pct: round2(100 - pct) } : null
  const age = now.getTime() - Date.parse(r.observed_at)
  const old = age > STALE_HOURS[period] * HOUR
  return { state: 'manual', period, record, derived, used: r.measure === 'usado' ? pct : (derived?.pct ?? null), old }
}

/** Contador automático: chamadas desta app à API do Gemini. Não é a quota do Antigravity. */
export type ApiUsage = { day: number; dayCap: number; last5h: number; last7d: number; readAt: string }

/** Polling leve ao nosso servidor (sem IA) e cache partilhada no servidor (~15 s) para proteger quota Supabase. */
export const USAGE_POLL_MS = 5_000
export const USAGE_SERVER_CACHE_MS = 15_000
export const USAGE_POLL_MAX_BACKOFF_MS = 300_000
export const USAGE_POLL_TIMEOUT_MS = 12_000

export type UsageSide = {
  text: string
  derived: boolean
  note?: string
  empty: boolean
}

/** Separação explícita de usado e restante (nunca só uma percentagem solta). */
export type UsageSplit = {
  used: UsageSide
  remaining: UsageSide
  /** Só quando measure === 'indefinido': guarda o texto original sem inventar sentido. */
  rawNote?: string
}

export const callsWord = (n: number) => (n === 1 ? 'chamada' : 'chamadas')

export function usageSplit(cell: UsageCell): UsageSplit {
  if (cell.state === 'aguardar') {
    return {
      used: { text: 'a aguardar leitura', derived: false, empty: true },
      remaining: { text: 'a aguardar leitura', derived: false, empty: true },
    }
  }
  const { record, derived } = cell
  if (record.measure === 'usado') {
    return {
      used: { text: pctText(record.pct), derived: false, empty: false },
      remaining: {
        text: pctText(derived?.pct ?? round2(100 - record.pct)),
        derived: true,
        note: 'derivado: 100 − usado',
        empty: false,
      },
    }
  }
  if (record.measure === 'restante') {
    return {
      used: {
        text: pctText(derived?.pct ?? round2(100 - record.pct)),
        derived: true,
        note: 'derivado: 100 − restante',
        empty: false,
      },
      remaining: { text: pctText(record.pct), derived: false, empty: false },
    }
  }
  return {
    used: { text: 'não indicado', derived: false, empty: true },
    remaining: { text: 'não indicado', derived: false, empty: true },
    rawNote: `Valor registado: ${pctText(record.pct)} (a fonte não indicou se é usado ou restante)`,
  }
}

export function apiUsageSplit(api: ApiUsage, period: '5h' | 'diario' | 'semanal'): UsageSplit {
  if (period === '5h') {
    return {
      used: { text: `${api.last5h} ${callsWord(api.last5h)}`, derived: false, empty: false },
      remaining: { text: 'sem teto na app', derived: false, empty: true },
    }
  }
  if (period === 'semanal') {
    return {
      used: { text: `${api.last7d} ${callsWord(api.last7d)}`, derived: false, empty: false },
      remaining: { text: 'sem teto na app', derived: false, empty: true },
    }
  }
  const rem = Math.max(0, api.dayCap - api.day)
  const usedPct = api.dayCap > 0 ? round2(Math.min(100, (api.day / api.dayCap) * 100)) : null
  const remPct = api.dayCap > 0 ? round2(Math.max(0, (rem / api.dayCap) * 100)) : null
  return {
    used: {
      text: `${api.day} de ${api.dayCap} ${callsWord(api.dayCap)}${usedPct !== null ? ` (${pctText(usedPct)})` : ''}`,
      derived: false,
      note: usedPct !== null ? 'percentagem derivada do teto diário' : undefined,
      empty: false,
    },
    remaining: {
      text: `${rem} ${callsWord(rem)}${remPct !== null ? ` (${pctText(remPct)})` : ''}`,
      derived: true,
      note: 'derivado: teto − usadas',
      empty: false,
    },
  }
}

/* ---------------- relógio, idade e contagem ao segundo (cálculo local) ---------------- */

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const days = Math.floor(s / 86_400)
  const hours = Math.floor((s % 86_400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  if (days > 0) return `${days}d ${hours}h ${mins}m ${secs}s`
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

export function formatAgeSeconds(iso: string | null, nowMs: number): string {
  if (!iso) return 'a aguardar leitura'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return 'a aguardar leitura'
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  return `há ${formatDurationSeconds(diffSec)}`
}

export function formatCountdownSeconds(resetsAtIso: string | null, nowMs: number): { text: string; expired: boolean } {
  if (!resetsAtIso) return { text: 'não indicado', expired: false }
  const ts = Date.parse(resetsAtIso)
  if (Number.isNaN(ts)) return { text: 'não indicado', expired: false }
  const diffMs = ts - nowMs
  if (diffMs <= 0) {
    return { text: `renovou há ${formatDurationSeconds(Math.floor(-diffMs / 1000))}`, expired: true }
  }
  return { text: `renova em ${formatDurationSeconds(Math.ceil(diffMs / 1000))}`, expired: false }
}

export function formatLisbonClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('pt-PT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Lisbon',
  })
}

export function formatLisbonDateTimeSeconds(iso: string): string {
  return new Date(iso).toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Lisbon',
  })
}

/** Próxima meia-noite em Lisboa (respeita mudança de hora inverno/verão). */
export function nextLisbonMidnight(nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs))
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value ?? 0)
  const nextDay = new Date(Date.UTC(g('year'), g('month') - 1, g('day') + 1))
  const y = nextDay.getUTCFullYear()
  const m = String(nextDay.getUTCMonth() + 1).padStart(2, '0')
  const d = String(nextDay.getUTCDate()).padStart(2, '0')
  const resolved = fromLisbonInput(`${y}-${m}-${d}T00:00`)
  return (resolved ?? nextDay).toISOString()
}

/* ---------------- snapshot ao vivo e versão ---------------- */

export type UsageLiveSnapshot = {
  v: string
  serverNow: string
  records: UsageRecord[] | null
  recordsError: boolean
  api: ApiUsage | null
  apiError: boolean
  alura?: AluraUsage | null
  aluraError?: boolean
  history?: UsageRecord[] | null
  historyError?: boolean
}

/** Resposta curta quando nada mudou desde ?v=<versão>: só a hora da leitura do servidor. */
export type UsageLiveSame = {
  same: true
  v: string
  serverNow: string
  apiReadAt: string | null
}

export type UsageLiveResponse = UsageLiveSnapshot | UsageLiveSame

function shortHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`
}

export function usageVersion(input: {
  records: UsageRecord[] | null
  recordsError: boolean
  api: ApiUsage | null
  apiError: boolean
  alura?: AluraUsage | null
  aluraError?: boolean
  history?: UsageRecord[] | null
  historyError?: boolean
}): string {
  const payload = {
    re: input.recordsError,
    r: (input.records ?? [])
      .map((r) => [r.id, r.provider, r.period, r.measure, r.pct, r.resets_at, r.observed_at, r.source, r.note, r.created_at])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
    ae: input.apiError,
    a: input.api ? [input.api.day, input.api.dayCap, input.api.last5h, input.api.last7d] : null,
    al: input.alura ?? null,
    ale: input.aluraError ?? false,
    he: input.historyError ?? false,
    h: input.history === undefined ? undefined : (input.history ?? []).map((r) => r.id),
  }
  return shortHash(JSON.stringify(payload))
}

export function buildUsageSnapshot(input: Omit<UsageLiveSnapshot, 'v'>): UsageLiveSnapshot {
  return { ...input, v: usageVersion(input) }
}

/** Um quadro por pessoa: as mesmas linhas no Office (2D, 3D e cartão). */
export type BoardRow = { key: string; label: string; cells: { period: UsagePeriod; text: string; split: UsageSplit; old: boolean; empty: boolean }[] }
export type UsageBoard = { rows: BoardRow[]; api: ApiUsage | null; alura: AluraBoardRow }

export const pctText = (n: number) => `${n.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}%`
export const measureText = (r: { measure: Measure; pct: number }) => (r.measure === 'indefinido' ? pctText(r.pct) : `${pctText(r.pct)} ${r.measure}`)

export function cellsFor(records: UsageRecord[], provider: UsageProvider, now: Date): UsageCell[] {
  return PROVIDER_PERIODS[provider].map((p) => usageCell(p, records.find((r) => r.provider === provider && r.period === p), now))
}

export function usageBoard(records: UsageRecord[], api: ApiUsage | null, now: Date, alura: AluraUsage | null = null): UsageBoard {
  return {
    api,
    alura: aluraBoardRow(alura, now),
    rows: USAGE_PROVIDERS.map((p) => ({
      key: p,
      label: PROVIDER_LABEL[p],
      cells: cellsFor(records, p, now).map((c) =>
        c.state === 'aguardar'
          ? { period: c.period, text: 'a aguardar leitura', split: usageSplit(c), old: false, empty: true }
          : { period: c.period, text: measureText(c.record), split: usageSplit(c), old: c.old, empty: false },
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
  const allowed = PROVIDER_PERIODS[provider]
  if (!allowed.includes(period)) return no('Esse período não existe para este fornecedor.')
  const measures: Measure[] = ['usado', 'restante', 'anulado']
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
