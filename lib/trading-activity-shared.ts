/**
 * Piso 2 — Trading Floor: tipos e lógica pura de atividade automática ligada ao Claude Auto trading (Bottrading).
 * Sem importações de servidor (sem Node nem Supabase), para partilhar entre servidor, cliente e testes.
 *
 * Papéis do piso:
 *  - Tomás: backtesting, validação estatística e ranking prop firm
 *  - Rafael: procura de trades ao vivo no NQ / US100 (sessões, sinais, posições)
 *  - Inês: risco, drawdown, regras de prop firm, pausas e alertas de execução
 *  - Maurício: coordenador que vê todos em tempo real e aprova/corta o que avança
 */

export const TRADER_IDS = ['mauricio', 'rafael', 'ines', 'tomas'] as const
export type TraderId = (typeof TRADER_IDS)[number]
export type WorkerTraderId = Exclude<TraderId, 'mauricio'>

export const TRADER_STATES = ['a_trabalhar', 'a_rever', 'em_reuniao', 'descanso'] as const
export type TraderState = (typeof TRADER_STATES)[number]

export const TRADER_LOCATIONS = ['gabinete', 'reunioes', 'cozinha', 'descanso'] as const
export type TraderLocation = (typeof TRADER_LOCATIONS)[number]

export const APPROVAL_DECISIONS = ['pendente', 'aprovado', 'cortado', 'revisao'] as const
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number]

export type ApprovalKind = 'estrategia' | 'backtest' | 'risco' | 'trade'
export type RiskLevel = 'ok' | 'atencao' | 'bloqueado'

export const TRADER_META: Record<TraderId, { name: string; shortRole: string; fullRole: string; accent: string; tag: string; boss?: boolean }> = {
  mauricio: {
    name: 'Maurício',
    shortRole: 'Aprova · Vê todos',
    fullRole: 'Coordenador · Aprova e supervisiona toda a equipa',
    accent: '#fbbf24',
    tag: 'Escritório principal · 6 ecrãs',
    boss: true,
  },
  rafael: {
    name: 'Rafael',
    shortRole: 'Procura trades NQ',
    fullRole: 'Trader · Procura setups e acompanha trades NQ / US100',
    accent: '#22d3ee',
    tag: 'Gabinete · 4 ecrãs',
  },
  ines: {
    name: 'Inês',
    shortRole: 'Risco & Prop Firms',
    fullRole: 'Risco · Drawdown, limites prop firm e saúde das contas',
    accent: '#f472b6',
    tag: 'Gabinete · 3 ecrãs',
  },
  tomas: {
    name: 'Tomás',
    shortRole: 'Backtesting',
    fullRole: 'Backtesting · Testes históricos e validação estatística',
    accent: '#a3e635',
    tag: 'Gabinete · 3 ecrãs',
  },
}

export const TRADER_STATE_LABEL: Record<TraderState, string> = {
  a_trabalhar: 'A trabalhar',
  a_rever: 'A rever / aprovar',
  em_reuniao: 'Em reunião pós-teste',
  descanso: 'Em pausa',
}

export const APPROVAL_DECISION_LABEL: Record<ApprovalDecision, string> = {
  pendente: 'Por aprovar',
  aprovado: 'Aprovado',
  cortado: 'Cortado',
  revisao: 'Em revisão',
}

export type TraderMetric = {
  label: string
  value: string
  tone?: 'ok' | 'warn' | 'bad' | 'info'
}

export type TraderFeedItem = {
  id: string
  title: string
  summary: string
  at: string | null
  status: 'ativo' | 'ok' | 'alerta' | 'reprovado' | 'pendente'
  meta?: string
}

export type TraderActivity = {
  id: TraderId
  name: string
  role: string
  accent: string
  state: TraderState
  location: TraderLocation
  headline: string
  detail: string
  source: 'claude_autotrading' | 'bottrading' | 'manual'
  updatedAt: string | null
  metrics: TraderMetric[]
  items: TraderFeedItem[]
}

export type ApprovalItem = {
  id: string
  title: string
  owner: WorkerTraderId
  kind: ApprovalKind
  summary: string
  metrics: string | null
  decision: ApprovalDecision
  decisionBy: 'mauricio' | 'antonio' | 'claude' | null
  decisionNote: string | null
  decisionAt: string | null
  at: string | null
}

export type TradingMarketSnapshot = {
  symbol: string
  price: number | null
  status: string | null
  bid: number | null
  offer: number | null
  updatedAt: string | null
  nqPrice: number | null
  nqUpdatedAt: string | null
}

export type TradingSnapshot = {
  now: string
  source: 'live' | 'parcial' | 'indisponivel'
  sourceLabel: string
  lastSyncAt: string | null
  market: TradingMarketSnapshot
  traders: Record<TraderId, TraderActivity>
  approvals: ApprovalItem[]
  overview: {
    activeCount: number
    pendingApprovals: number
    openPositions: number
    riskLevel: RiskLevel
    totalRuns: number
    passedRuns: number
    pausedAccounts: number
  }
  warnings: string[]
}

/* ---------------- overrides persistidos (Claude Auto trading + decisões do Maurício) ---------------- */

export type TraderOverrideEntry = {
  state: TraderState
  task: string
  detail?: string | null
  location?: TraderLocation | null
  by: 'claude' | 'muse' | 'gemini' | 'antonio'
  updatedAt: string
  expiresAt: string
}

export type StoredApprovalDecision = {
  decision: Exclude<ApprovalDecision, 'pendente'>
  note?: string | null
  by: 'mauricio' | 'antonio' | 'claude'
  at: string
}

export type CustomApprovalProposal = {
  id: string
  title: string
  owner: WorkerTraderId
  kind: ApprovalKind
  summary: string
  metrics?: string | null
  at: string | null
}

export type TradingOverrideStore = {
  traders?: Partial<Record<TraderId, TraderOverrideEntry>>
  approvals?: Record<string, StoredApprovalDecision>
  customApprovals?: CustomApprovalProposal[]
  meetingActiveUntil?: string | null
}

/* ---------------- tipos brutos lidos do Bottrading (Claude Auto trading) ---------------- */

export type BotRunRow = {
  id: string
  variant: string
  period: string
  verdict: string | null
  created_at: string
  pooled?: { n?: number; t?: number; meanR?: number } | null
}

export type BotAgentLogRow = {
  id: number
  at: string
  kind: string | null
  message: string
  details?: string[] | null
}

export type BotAccountRow = {
  id: number
  name: string
  venue: string | null
  balance: number
  start_balance: number
  last_run: string | null
}

export type BotPositionRow = {
  id: number
  account: number | null
  coin: string | null
  strategy: string | null
  status: string | null
  entry_time: string | null
  entry_price: number | null
  stop: number | null
  risk_eur: number | null
  pnl_eur: number | null
  r: number | null
  side: number | null
}

export type BotJournalRow = {
  id: number
  at: string
  account: number | null
  coin: string | null
  strategy: string | null
  r: number | null
  pnl: number | null
  causa: string | null
  porque: string | null
  licao: string | null
  estado: string | null
}

export type BotPauseRow = {
  account?: number | null
  reason?: string | null
  until?: string | null
  at?: string | null
  [k: string]: unknown
}

export type BotStrategyScan = {
  estrategia?: string
  agora?: string
}

export type BotLiveState = {
  at?: string
  px?: number
  fonte?: string
  moeda?: string
  saldo?: number
  corrida?: string
  estrategias?: BotStrategyScan[]
}

export type BotPriceState = {
  at?: string
  px?: number
  bid?: number
  offer?: number
  estado?: string
}

export type BotRankingEntry = {
  pos?: number
  num?: string
  score?: number
  win?: number
  t?: number
  n?: number
  passa?: boolean
  nota?: string
  prop?: number
}

export type BotRawData = {
  ok: boolean
  partial?: boolean
  error?: string | null
  runs: BotRunRow[]
  agentLog: BotAgentLogRow[]
  accounts: BotAccountRow[]
  positions: BotPositionRow[]
  journal: BotJournalRow[]
  pauses: BotPauseRow[]
  nqLive: { value: BotLiveState; updated_at: string } | null
  nasLive: { value: BotLiveState; updated_at: string } | null
  nasLive731: { value: BotLiveState; updated_at: string } | null
  nasPx: { value: BotPriceState; updated_at: string } | null
  nasPx731: { value: BotPriceState; updated_at: string } | null
  nasHost: { value: { log?: string }; updated_at: string } | null
  ranking: { value: { top?: BotRankingEntry[] }; updated_at: string } | null
}

/* ---------------- formatação & utilitários ---------------- */

const FRESH_MARKET_MS = 20 * 60_000
const FRESH_SCAN_MS = 90 * 60_000
const RECENT_RUN_ACTIVE_MS = 6 * 3600_000

const ageMs = (iso: string | null | undefined, now: Date) => {
  if (!iso) return Infinity
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? Math.max(0, now.getTime() - ms) : Infinity
}

const newestIso = (...isos: (string | null | undefined)[]): string | null => {
  let best: string | null = null
  let bestMs = -Infinity
  for (const iso of isos) {
    if (!iso) continue
    const ms = Date.parse(iso)
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms
      best = iso
    }
  }
  return best
}

const fmtPrice = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : '—'

const fmtPct = (pct: number) => `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`

const fmtR = (r: number | null | undefined) =>
  typeof r === 'number' && Number.isFinite(r) ? `${r >= 0 ? '+' : ''}${r.toFixed(2).replace('.', ',')}R` : '—'

const shortVariant = (v: string, max = 38) => (v.length > max ? `${v.slice(0, max - 1)}…` : v)

const isPassedVerdict = (v: string | null | undefined) => !!v && /^passa\b/i.test(v.trim())

const isActiveSignal = (agora: string | undefined) => {
  const s = (agora ?? '').trim().toLowerCase()
  return !!s && s !== 'sem sinal' && !s.startsWith('sem sinal') && !s.startsWith('espera ') && !s.startsWith('entra as ')
}

const activeOverride = (entry: TraderOverrideEntry | undefined, now: Date): TraderOverrideEntry | null => {
  if (!entry || !entry.task?.trim()) return null
  const exp = Date.parse(entry.expiresAt)
  if (!Number.isFinite(exp) || now.getTime() > exp) return null
  return entry
}

const defaultLocationFor = (id: TraderId, state: TraderState): TraderLocation => {
  if (state === 'em_reuniao') return 'reunioes'
  if (state === 'descanso') return id === 'ines' ? 'cozinha' : 'descanso'
  return 'gabinete'
}

/* ---------------- construtor puro do snapshot ---------------- */

export function buildTradingSnapshot(raw: BotRawData, store: TradingOverrideStore | null, now: Date): TradingSnapshot {
  const warnings: string[] = []
  if (!raw.ok) warnings.push(raw.error || 'Sem ligação ao feed do Bottrading / Claude Auto trading.')
  else if (raw.partial) warnings.push('Leitura parcial do Bottrading: alguns blocos não responderam.')

  const meetingActive = !!store?.meetingActiveUntil && Date.parse(store.meetingActiveUntil) > now.getTime()

  /* ---------- 1. TOMÁS · BACKTESTING ---------- */
  const tomasOv = activeOverride(store?.traders?.tomas, now)
  const totalRuns = raw.runs.length
  const passedRunsList = raw.runs.filter((r) => isPassedVerdict(r.verdict))
  const passedRuns = passedRunsList.length
  const latestRun = raw.runs[0] ?? null
  const latestPass = passedRunsList[0] ?? null
  const topRank = raw.ranking?.value?.top?.[0] ?? null
  const tomasUpdatedAt = newestIso(tomasOv?.updatedAt, latestRun?.created_at, raw.ranking?.updated_at)

  let tomasState: TraderState = 'descanso'
  let tomasLocation: TraderLocation = 'descanso'
  let tomasHeadline = 'Sem backtests ativos'
  let tomasDetail = 'A aguardar novo lote de backtesting do Claude Auto trading.'
  let tomasSource: TraderActivity['source'] = raw.ok ? 'bottrading' : 'manual'

  if (tomasOv) {
    tomasState = tomasOv.state
    tomasLocation = tomasOv.location ?? defaultLocationFor('tomas', tomasOv.state)
    tomasHeadline = tomasOv.task
    tomasDetail = tomasOv.detail?.trim() || `Atualizado via Claude Auto trading (${tomasOv.by}).`
    tomasSource = tomasOv.by === 'antonio' ? 'manual' : 'claude_autotrading'
  } else if (meetingActive) {
    tomasState = 'em_reuniao'
    tomasLocation = 'reunioes'
    tomasHeadline = topRank ? `Reunião pós-teste · líder ${topRank.num ?? '#715'}` : 'Em reunião pós-teste com Maurício'
    tomasDetail = 'A apresentar resultados de backtesting e taxa de aprovação na sala de reuniões.'
  } else if (latestRun && ageMs(latestRun.created_at, now) <= RECENT_RUN_ACTIVE_MS) {
    tomasState = 'a_trabalhar'
    tomasLocation = 'gabinete'
    const passTag = isPassedVerdict(latestRun.verdict) ? 'PASSA' : 'REPROVADA'
    tomasHeadline = `Backtest · ${passTag} (${fmtR(latestRun.pooled?.meanR)})`
    tomasDetail = `Última corrida: ${shortVariant(latestRun.variant, 56)} · ${latestRun.verdict ?? latestRun.period}.`
  } else if (topRank || totalRuns > 0) {
    tomasState = 'a_rever'
    tomasLocation = 'gabinete'
    tomasHeadline = topRank
      ? `Backtesting · líder ${topRank.num ?? 'top'} (${topRank.score?.toFixed(1) ?? '—'}/100)`
      : `Backtesting · ${passedRuns}/${totalRuns} aprovados`
    tomasDetail = topRank
      ? `${passedRuns} de ${totalRuns} variantes passaram · melhor candidata ${topRank.num ?? ''} com win rate ${topRank.win ?? '—'}% e t ${topRank.t ?? '—'}.`
      : `${passedRuns} variantes aprovadas em ${totalRuns} corridas históricas registadas no Bottrading.`
  }

  const tomasItems: TraderFeedItem[] = []
  if (topRank) {
    tomasItems.push({
      id: `rank-${topRank.num ?? '1'}`,
      title: `Ranking #1 · ${topRank.num ?? 'Top'} (${topRank.score?.toFixed(1) ?? '—'}/100)`,
      summary: `${topRank.nota ?? 'Líder atual do ranking prop firm'} · win ${topRank.win ?? '—'}% · t ${topRank.t ?? '—'} · ${topRank.n ?? '—'} trades.`,
      at: raw.ranking?.updated_at ?? null,
      status: topRank.passa ? 'ok' : 'pendente',
      meta: topRank.passa ? 'PASSA critério' : 'Em avaliação',
    })
  }
  for (const run of raw.runs.slice(0, 5)) {
    const ok = isPassedVerdict(run.verdict)
    tomasItems.push({
      id: `run-${run.id}`,
      title: shortVariant(run.variant, 48),
      summary: run.verdict ?? `${run.period} · ${fmtR(run.pooled?.meanR)}`,
      at: run.created_at,
      status: ok ? 'ok' : 'reprovado',
      meta: run.pooled?.n ? `${run.pooled.n} trades · t ${run.pooled.t ?? '—'}` : run.period,
    })
  }

  const tomas: TraderActivity = {
    id: 'tomas',
    name: TRADER_META.tomas.name,
    role: TRADER_META.tomas.shortRole,
    accent: TRADER_META.tomas.accent,
    state: tomasState,
    location: tomasLocation,
    headline: tomasHeadline,
    detail: tomasDetail,
    source: tomasSource,
    updatedAt: tomasUpdatedAt,
    metrics: [
      { label: 'Corridas', value: String(totalRuns), tone: 'info' },
      { label: 'PASSA', value: String(passedRuns), tone: passedRuns > 0 ? 'ok' : 'warn' },
      { label: 'Líder ranking', value: topRank ? `${topRank.num ?? '#1'} · ${topRank.score?.toFixed(1) ?? '—'}` : '—', tone: topRank?.passa ? 'ok' : 'info' },
      { label: 'Último R', value: fmtR(latestRun?.pooled?.meanR), tone: (latestRun?.pooled?.meanR ?? 0) > 0 ? 'ok' : 'warn' },
    ],
    items: tomasItems,
  }

  /* ---------- 2. RAFAEL · PROCURA TRADES NQ ---------- */
  const rafaelOv = activeOverride(store?.traders?.rafael, now)
  const pxMain = raw.nasPx?.value ?? raw.nasPx731?.value ?? null
  const pxUpdatedAt = newestIso(raw.nasPx?.updated_at, raw.nasPx731?.updated_at, pxMain?.at)
  const live715 = raw.nasLive?.value ?? null
  const live790 = raw.nasLive731?.value ?? null
  const nqLive = raw.nqLive?.value ?? null
  const liveUpdatedAt = newestIso(raw.nasLive?.updated_at, raw.nasLive731?.updated_at, raw.nqLive?.updated_at, pxUpdatedAt)

  const scanners: { account: string; name: string; status: string; active: boolean }[] = []
  for (const [label, src] of [
    ['US100 #715', live715],
    ['Lucid #790', live790],
    ['NQ C22/SMC', nqLive],
  ] as const) {
    for (const s of src?.estrategias ?? []) {
      const name = s.estrategia?.trim()
      if (!name) continue
      const st = s.agora?.trim() || 'sem sinal'
      scanners.push({ account: label, name, status: st, active: isActiveSignal(st) })
    }
  }
  const activeSignals = scanners.filter((s) => s.active)
  const openPositions = raw.positions.filter((p) => (p.status ?? '').toLowerCase() === 'open')
  const isNqPosition = (p: BotPositionRow) =>
    p.account === 5 ||
    p.account === 6 ||
    p.account === 7 ||
    /nq|us100|nas100|mnq/i.test(`${p.coin ?? ''} ${p.strategy ?? ''}`)
  const openNqPositions = openPositions.filter(isNqPosition)
  const nqLogs = raw.agentLog.filter((l) => /nq|us100|nas100|#d5|#d6|#715|#790/i.test(l.message)).slice(0, 6)
  const marketTradeable = (pxMain?.estado ?? '').toUpperCase() === 'TRADEABLE'
  const marketFresh = ageMs(liveUpdatedAt, now) <= FRESH_MARKET_MS
  const scanRecent = ageMs(liveUpdatedAt, now) <= FRESH_SCAN_MS
  const currentPrice = pxMain?.px ?? live715?.px ?? live790?.px ?? nqLive?.px ?? null
  const rafaelUpdatedAt = newestIso(rafaelOv?.updatedAt, liveUpdatedAt, nqLogs[0]?.at)

  let rafaelState: TraderState = 'descanso'
  let rafaelLocation: TraderLocation = 'descanso'
  let rafaelHeadline = 'Sem sessão NQ ativa'
  let rafaelDetail = 'A aguardar abertura ou atualização do feed NQ / US100.'
  let rafaelSource: TraderActivity['source'] = raw.ok ? 'bottrading' : 'manual'

  if (rafaelOv) {
    rafaelState = rafaelOv.state
    rafaelLocation = rafaelOv.location ?? defaultLocationFor('rafael', rafaelOv.state)
    rafaelHeadline = rafaelOv.task
    rafaelDetail = rafaelOv.detail?.trim() || `Atualizado via Claude Auto trading (${rafaelOv.by}).`
    rafaelSource = rafaelOv.by === 'antonio' ? 'manual' : 'claude_autotrading'
  } else if (meetingActive) {
    rafaelState = 'em_reuniao'
    rafaelLocation = 'reunioes'
    rafaelHeadline = `Reunião pós-teste · NQ ${fmtPrice(currentPrice)}`
    rafaelDetail = 'A rever entradas e execuções NQ / US100 com a equipa.'
  } else if (activeSignals.length > 0) {
    rafaelState = 'a_trabalhar'
    rafaelLocation = 'gabinete'
    rafaelHeadline = `Sinal NQ · ${activeSignals[0].name}`
    rafaelDetail = `${activeSignals.length} sinal(is) ativo(s) em ${scanners.length} scanners · US100 a ${fmtPrice(currentPrice)}.`
  } else if (openNqPositions.length > 0) {
    rafaelState = 'a_trabalhar'
    rafaelLocation = 'gabinete'
    const first = openNqPositions[0]
    rafaelHeadline = `Trade NQ aberta · ${(first.coin ?? 'NQ').toUpperCase()} (${first.strategy ?? 'demo'})`
    rafaelDetail = `${openNqPositions.length} posição(ões) NQ aberta(s) em acompanhamento · ${scanners.length} scanners NQ/US100 ligados.`
  } else if (marketFresh && (marketTradeable || scanners.length > 0)) {
    rafaelState = 'a_trabalhar'
    rafaelLocation = 'gabinete'
    rafaelHeadline = `A procurar trades NQ · US100 ${fmtPrice(currentPrice)}`
    rafaelDetail = `${scanners.length} estratégias NQ/US100 em vigilância ao vivo (${marketTradeable ? 'mercado TRADEABLE' : pxMain?.estado ?? 'demo ativa'}), sem gatilho de entrada neste minuto.`
  } else if (scanRecent && scanners.length > 0) {
    rafaelState = 'a_rever'
    rafaelLocation = 'gabinete'
    rafaelHeadline = `A rever setups NQ · ${fmtPrice(currentPrice)}`
    rafaelDetail = `${scanners.length} scanners NQ/US100 preparados · mercado ${pxMain?.estado ?? 'fora de hora'}.`
  }

  const rafaelItems: TraderFeedItem[] = []
  for (const sig of activeSignals.slice(0, 3)) {
    rafaelItems.push({
      id: `sig-${sig.account}-${sig.name}`,
      title: `Sinal ativo · ${sig.name}`,
      summary: `${sig.account}: ${sig.status}`,
      at: liveUpdatedAt,
      status: 'ativo',
      meta: sig.account,
    })
  }
  for (const pos of openNqPositions.slice(0, 3)) {
    rafaelItems.push({
      id: `pos-${pos.id}`,
      title: `Trade NQ aberta · ${(pos.coin ?? 'NQ').toUpperCase()} (${pos.strategy ?? 'estratégia'})`,
      summary: `Entrada ${fmtPrice(pos.entry_price)} · Stop ${fmtPrice(pos.stop)} · Risco ${pos.risk_eur ? `${Math.round(pos.risk_eur)} €` : '1%'}`,
      at: pos.entry_time,
      status: 'ativo',
      meta: pos.side === -1 ? 'SHORT' : 'LONG',
    })
  }
  for (const log of nqLogs.slice(0, 4)) {
    const isLoss = /-\d/.test(log.message)
    const isWin = /\+\d/.test(log.message)
    rafaelItems.push({
      id: `log-${log.id}`,
      title: log.message,
      summary: log.details?.filter(Boolean).slice(0, 2).join(' · ') || 'Execução registada no diário do Bottrading.',
      at: log.at,
      status: isWin ? 'ok' : isLoss ? 'alerta' : 'pendente',
      meta: log.kind ?? 'demo',
    })
  }
  if (rafaelItems.length < 4) {
    for (const sc of scanners.filter((x) => !x.active).slice(0, 4 - rafaelItems.length)) {
      rafaelItems.push({
        id: `scan-${sc.account}-${sc.name}`,
        title: `${sc.name} (${sc.account})`,
        summary: sc.status,
        at: liveUpdatedAt,
        status: 'pendente',
        meta: 'Scanner',
      })
    }
  }

  const rafael: TraderActivity = {
    id: 'rafael',
    name: TRADER_META.rafael.name,
    role: TRADER_META.rafael.shortRole,
    accent: TRADER_META.rafael.accent,
    state: rafaelState,
    location: rafaelLocation,
    headline: rafaelHeadline,
    detail: rafaelDetail,
    source: rafaelSource,
    updatedAt: rafaelUpdatedAt,
    metrics: [
      { label: 'US100 / NQ', value: fmtPrice(currentPrice), tone: marketTradeable ? 'ok' : 'info' },
      { label: 'Mercado', value: pxMain?.estado ?? (marketFresh ? 'ATIVO' : 'ESPERA'), tone: marketTradeable ? 'ok' : 'warn' },
      { label: 'Scanners NQ', value: `${activeSignals.length}/${scanners.length}`, tone: activeSignals.length > 0 ? 'ok' : 'info' },
      { label: 'Abertas NQ', value: String(openNqPositions.length), tone: openNqPositions.length > 0 ? 'warn' : 'info' },
    ],
    items: rafaelItems,
  }

  /* ---------- 3. INÊS · RISCO & PROP FIRMS ---------- */
  const inesOv = activeOverride(store?.traders?.ines, now)
  const hostLog = raw.nasHost?.value?.log ?? ''
  const hasSyncError = /falhou|error|erro|400|500/i.test(hostLog)
  const accountStats = raw.accounts.map((a) => {
    // usar saldo ao vivo quando a conta Capital.com já reportou valor mais recente
    const liveBalance =
      a.id === 6 && typeof live715?.saldo === 'number'
        ? live715.saldo
        : a.id === 7 && typeof live790?.saldo === 'number'
          ? live790.saldo
          : a.balance
    const start = a.start_balance || 1
    const pct = ((liveBalance - start) / start) * 100
    const ddPct = Math.min(0, pct)
    return { ...a, liveBalance, pct, ddPct }
  })
  const lucidAcc = accountStats.find((a) => /lucid|#790/i.test(a.name)) ?? null
  const worstDd = accountStats.reduce((min, a) => Math.min(min, a.ddPct), 0)
  const openRiskTotal = openPositions.reduce((sum, p) => sum + (typeof p.risk_eur === 'number' ? p.risk_eur : 0), 0)
  const pausedAccounts = raw.pauses.length

  let riskLevel: RiskLevel = 'ok'
  if (pausedAccounts > 0 || worstDd <= -4) riskLevel = 'bloqueado'
  else if (hasSyncError || worstDd <= -1.5 || openPositions.length > 0) riskLevel = 'atencao'

  const inesUpdatedAt = newestIso(
    inesOv?.updatedAt,
    raw.nasHost?.updated_at,
    ...raw.accounts.map((a) => a.last_run),
    raw.journal[0]?.at,
  )

  let inesState: TraderState = 'descanso'
  let inesLocation: TraderLocation = 'cozinha'
  let inesHeadline = 'Sem alertas de risco'
  let inesDetail = 'Contas em repouso, sem violações de drawdown nem pausas ativas.'
  let inesSource: TraderActivity['source'] = raw.ok ? 'bottrading' : 'manual'

  if (inesOv) {
    inesState = inesOv.state
    inesLocation = inesOv.location ?? defaultLocationFor('ines', inesOv.state)
    inesHeadline = inesOv.task
    inesDetail = inesOv.detail?.trim() || `Atualizado via Claude Auto trading (${inesOv.by}).`
    inesSource = inesOv.by === 'antonio' ? 'manual' : 'claude_autotrading'
  } else if (meetingActive) {
    inesState = 'em_reuniao'
    inesLocation = 'reunioes'
    inesHeadline = `Reunião pós-teste · risco ${riskLevel.toUpperCase()}`
    inesDetail = 'A validar drawdown, consistência e regras de prop firm na revisão da equipa.'
  } else if (riskLevel === 'bloqueado') {
    inesState = 'a_rever'
    inesLocation = 'gabinete'
    inesHeadline = pausedAccounts > 0 ? `Risco BLOQUEADO · ${pausedAccounts} pausa(s)` : `Alerta drawdown · ${fmtPct(worstDd)}`
    inesDetail = pausedAccounts > 0
      ? `Há ${pausedAccounts} conta(s) em pausa de risco no Bottrading — revisão obrigatória antes de retomar.`
      : `Drawdown atingiu ${fmtPct(worstDd)} — limite de segurança prop firm em vigilância máxima.`
  } else if (hasSyncError) {
    inesState = 'a_rever'
    inesLocation = 'gabinete'
    inesHeadline = `Risco · alerta sync Capital.com (${lucidAcc ? fmtPct(lucidAcc.pct) : fmtPct(worstDd)})`
    inesDetail = `Bot US100 ativo, mas nas_paper_sync devolveu erro no host. ${pausedAccounts} pausas de risco; ${openPositions.length} posição(ões) aberta(s).`
  } else if (marketFresh || openPositions.length > 0 || accountStats.some((a) => ageMs(a.last_run, now) <= FRESH_SCAN_MS)) {
    inesState = 'a_trabalhar'
    inesLocation = 'gabinete'
    inesHeadline = lucidAcc
      ? `A vigiar risco · Lucid #790 ${fmtPct(lucidAcc.pct)} · 0 pausas`
      : `A vigiar risco · ${accountStats.length} contas · 0 pausas`
    inesDetail = `Limites prop firm dentro da margem (${fmtPct(worstDd)} pior variação) · ${openPositions.length} posição(ões) aberta(s).`
  }

  const inesItems: TraderFeedItem[] = []
  if (pausedAccounts > 0) {
    for (let i = 0; i < raw.pauses.length; i++) {
      const pz = raw.pauses[i]
      inesItems.push({
        id: `pause-${i}`,
        title: `Pausa de risco ativa${pz.account ? ` · Conta #${pz.account}` : ''}`,
        summary: String(pz.reason ?? 'Limite de risco acionado no Bottrading.'),
        at: typeof pz.at === 'string' ? pz.at : null,
        status: 'reprovado',
        meta: 'BLOQUEADO',
      })
    }
  }
  if (hasSyncError) {
    inesItems.push({
      id: 'host-sync-warn',
      title: 'Alerta técnico · nas_paper_sync com erro',
      summary: 'O bot US100 correu no host, mas o sync para paper_account devolveu erro SQL ("column reference r is ambiguous").',
      at: raw.nasHost?.updated_at ?? null,
      status: 'alerta',
      meta: 'Host US100',
    })
  }
  for (const acc of accountStats) {
    inesItems.push({
      id: `acc-${acc.id}`,
      title: `${acc.name} (${fmtPct(acc.pct)})`,
      summary: `Saldo ${acc.liveBalance.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} vs base ${acc.start_balance.toLocaleString('pt-PT')} · venue ${acc.venue ?? 'demo'}.`,
      at: acc.last_run,
      status: acc.ddPct <= -4 ? 'reprovado' : acc.ddPct <= -1.5 ? 'alerta' : 'ok',
      meta: acc.ddPct <= -1.5 ? 'Vigiar DD' : 'Dentro do limite',
    })
  }
  for (const j of raw.journal.slice(0, 2)) {
    inesItems.push({
      id: `journal-${j.id}`,
      title: `Revisão · ${(j.coin ?? 'trade').toUpperCase()} ${fmtR(j.r)} (${j.causa ?? 'diário'})`,
      summary: j.licao || j.porque || 'Registo pós-trade de risco.',
      at: j.at,
      status: (j.r ?? 0) >= 0 ? 'ok' : 'alerta',
      meta: j.estado ?? 'diário',
    })
  }

  const ines: TraderActivity = {
    id: 'ines',
    name: TRADER_META.ines.name,
    role: TRADER_META.ines.shortRole,
    accent: TRADER_META.ines.accent,
    state: inesState,
    location: inesLocation,
    headline: inesHeadline,
    detail: inesDetail,
    source: inesSource,
    updatedAt: inesUpdatedAt,
    metrics: [
      { label: 'Estado risco', value: riskLevel === 'ok' ? 'OK' : riskLevel === 'atencao' ? 'ATENÇÃO' : 'BLOQUEADO', tone: riskLevel === 'ok' ? 'ok' : riskLevel === 'atencao' ? 'warn' : 'bad' },
      { label: 'Lucid #790', value: lucidAcc ? fmtPct(lucidAcc.pct) : '—', tone: lucidAcc && lucidAcc.ddPct <= -1.5 ? 'warn' : 'ok' },
      { label: 'Pior variação', value: fmtPct(worstDd), tone: worstDd <= -4 ? 'bad' : worstDd <= -1.5 ? 'warn' : 'ok' },
      { label: 'Pausas / Exposição', value: `${pausedAccounts} · ${openRiskTotal > 0 ? `${Math.round(openRiskTotal)} €` : '0 €'}`, tone: pausedAccounts > 0 ? 'bad' : 'info' },
    ],
    items: inesItems,
  }

  /* ---------- 4. FILA DE APROVAÇÕES & MAURÍCIO (APROVA / VÊ TODOS) ---------- */
  const storedDecisions = store?.approvals ?? {}
  const rawProposals: CustomApprovalProposal[] = []

  if (topRank) {
    rawProposals.push({
      id: `cand-rank-${topRank.num ?? 'top'}`,
      title: `Estratégia ${topRank.num ?? 'Top'} · Ranking Prop Firm`,
      owner: 'tomas',
      kind: 'estrategia',
      summary: topRank.nota || 'Candidata líder no ranking de backtesting do Bottrading.',
      metrics: `Score ${topRank.score?.toFixed(1) ?? '—'}/100 · Win ${topRank.win ?? '—'}% · t ${topRank.t ?? '—'} · ${topRank.n ?? '—'} trades`,
      at: raw.ranking?.updated_at ?? null,
    })
  }
  if (latestPass) {
    rawProposals.push({
      id: `run-pass-${latestPass.id.slice(0, 36)}`,
      title: `Backtest PASSA · ${shortVariant(latestPass.variant, 36)}`,
      owner: 'tomas',
      kind: 'backtest',
      summary: latestPass.verdict || 'Variante aprovada no filtro estatístico de backtest.',
      metrics: `${fmtR(latestPass.pooled?.meanR)} · t ${latestPass.pooled?.t ?? '—'} · ${latestPass.pooled?.n ?? '—'} trades`,
      at: latestPass.created_at,
    })
  }
  if (lucidAcc) {
    rawProposals.push({
      id: `risk-lucid-${lucidAcc.id}`,
      title: `Validação Risco · ${lucidAcc.name}`,
      owner: 'ines',
      kind: 'risco',
      summary: hasSyncError
        ? 'Conta paper Lucid em curso, mas sync do host Capital.com requer correção antes de qualquer avaliação prop firm.'
        : 'Avaliação contínua de drawdown e regras Lucid 50K em conta paper congelada.',
      metrics: `Variação ${fmtPct(lucidAcc.pct)} · ${pausedAccounts} pausas · ${openPositions.length} abertas`,
      at: lucidAcc.last_run,
    })
  }
  if (activeSignals.length > 0) {
    rawProposals.push({
      id: `nq-signal-${activeSignals[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`,
      title: `Sinal NQ · ${activeSignals[0].name}`,
      owner: 'rafael',
      kind: 'trade',
      summary: `${activeSignals[0].account}: ${activeSignals[0].status}`,
      metrics: `US100 ${fmtPrice(currentPrice)} · ${pxMain?.estado ?? 'demo'}`,
      at: liveUpdatedAt,
    })
  } else if (openNqPositions.length > 0) {
    const p0 = openNqPositions[0]
    rawProposals.push({
      id: `pos-open-${p0.id}`,
      title: `Trade NQ aberta · ${(p0.coin ?? 'NQ').toUpperCase()} (${p0.strategy ?? 'demo'})`,
      owner: 'rafael',
      kind: 'trade',
      summary: `Entrada ${fmtPrice(p0.entry_price)} com stop a ${fmtPrice(p0.stop)} — validar manutenção do risco.`,
      metrics: `Risco ${p0.risk_eur ? `${Math.round(p0.risk_eur)} €` : '1%'}`,
      at: p0.entry_time,
    })
  }
  for (const extra of store?.customApprovals ?? []) {
    if (!rawProposals.some((p) => p.id === extra.id)) rawProposals.unshift(extra)
  }

  const approvals: ApprovalItem[] = rawProposals.slice(0, 8).map((p) => {
    const saved = storedDecisions[p.id]
    return {
      id: p.id,
      title: p.title,
      owner: p.owner,
      kind: p.kind,
      summary: p.summary,
      metrics: p.metrics ?? null,
      decision: saved?.decision ?? 'pendente',
      decisionBy: saved?.by ?? null,
      decisionNote: saved?.note ?? null,
      decisionAt: saved?.at ?? null,
      at: p.at,
    }
  })

  const workers = [rafael, ines, tomas]
  const activeWorkers = workers.filter((w) => w.state !== 'descanso')
  const pendingApprovals = approvals.filter((a) => a.decision === 'pendente').length
  const mauricioOv = activeOverride(store?.traders?.mauricio, now)
  const mauricioUpdatedAt = newestIso(
    mauricioOv?.updatedAt,
    ...workers.map((w) => w.updatedAt),
    ...approvals.map((a) => a.decisionAt),
  )

  let mauricioState: TraderState = 'descanso'
  let mauricioLocation: TraderLocation = 'descanso'
  let mauricioHeadline = 'Equipa em espera'
  let mauricioDetail = 'Sem atividade imediata nos 3 gabinetes nem itens por aprovar.'
  let mauricioSource: TraderActivity['source'] = raw.ok ? 'bottrading' : 'manual'

  if (mauricioOv) {
    mauricioState = mauricioOv.state
    mauricioLocation = mauricioOv.location ?? defaultLocationFor('mauricio', mauricioOv.state)
    mauricioHeadline = mauricioOv.task
    mauricioDetail = mauricioOv.detail?.trim() || `Coordenação registada (${mauricioOv.by}).`
    mauricioSource = mauricioOv.by === 'antonio' ? 'manual' : 'claude_autotrading'
  } else if (meetingActive || workers.some((w) => w.state === 'em_reuniao')) {
    mauricioState = 'em_reuniao'
    mauricioLocation = 'reunioes'
    mauricioHeadline = `Reunião pós-teste · ${pendingApprovals} por aprovar`
    mauricioDetail = 'A presidir à revisão pós-teste com Tomás, Rafael e Inês.'
  } else if (pendingApprovals > 0 || riskLevel === 'bloqueado') {
    mauricioState = 'a_rever'
    mauricioLocation = 'gabinete'
    mauricioHeadline = `Vê todos (${activeWorkers.length}/3) · ${pendingApprovals} por aprovar`
    mauricioDetail = `A supervisionar Tomás (backtesting), Rafael (NQ) e Inês (risco). ${pendingApprovals} item(ns) aguardam aprovação do Maurício.`
  } else if (activeWorkers.length > 0) {
    mauricioState = 'a_trabalhar'
    mauricioLocation = 'gabinete'
    mauricioHeadline = `A supervisionar ${activeWorkers.length}/3 · fila limpa`
    mauricioDetail = `Todos os 3 postos em acompanhamento ao vivo, sem aprovações pendentes.`
  }

  const mauricioItems: TraderFeedItem[] = workers.map((w) => ({
    id: `watch-${w.id}`,
    title: `${w.name} (${w.role}) · ${TRADER_STATE_LABEL[w.state]}`,
    summary: `${w.headline} — ${w.detail}`,
    at: w.updatedAt,
    status: w.state === 'descanso' ? 'pendente' : w.id === 'ines' && riskLevel !== 'ok' ? 'alerta' : 'ativo',
    meta: w.source === 'claude_autotrading' ? 'Claude Auto trading' : 'Bottrading ao vivo',
  }))

  const mauricio: TraderActivity = {
    id: 'mauricio',
    name: TRADER_META.mauricio.name,
    role: TRADER_META.mauricio.shortRole,
    accent: TRADER_META.mauricio.accent,
    state: mauricioState,
    location: mauricioLocation,
    headline: mauricioHeadline,
    detail: mauricioDetail,
    source: mauricioSource,
    updatedAt: mauricioUpdatedAt,
    metrics: [
      { label: 'Equipa ativa', value: `${activeWorkers.length}/3`, tone: activeWorkers.length > 0 ? 'ok' : 'warn' },
      { label: 'Por aprovar', value: String(pendingApprovals), tone: pendingApprovals > 0 ? 'warn' : 'ok' },
      { label: 'Risco global', value: riskLevel === 'ok' ? 'OK' : riskLevel === 'atencao' ? 'ATENÇÃO' : 'BLOQUEADO', tone: riskLevel === 'ok' ? 'ok' : riskLevel === 'atencao' ? 'warn' : 'bad' },
      { label: 'US100 / NQ', value: fmtPrice(currentPrice), tone: marketTradeable ? 'ok' : 'info' },
    ],
    items: mauricioItems,
  }

  const lastSyncAt = newestIso(liveUpdatedAt, latestRun?.created_at, raw.nasHost?.updated_at, mauricioUpdatedAt)

  return {
    now: now.toISOString(),
    source: !raw.ok ? 'indisponivel' : raw.partial ? 'parcial' : 'live',
    sourceLabel: !raw.ok
      ? 'Claude Auto trading indisponível'
      : raw.partial
        ? 'Claude Auto trading · leitura parcial'
        : 'Ligado ao Claude Auto trading (Bottrading)',
    lastSyncAt,
    market: {
      symbol: 'US100 / NQ',
      price: currentPrice,
      status: pxMain?.estado ?? (marketFresh ? 'ATIVO' : null),
      bid: pxMain?.bid ?? null,
      offer: pxMain?.offer ?? null,
      updatedAt: pxUpdatedAt,
      nqPrice: nqLive?.px ?? null,
      nqUpdatedAt: raw.nqLive?.updated_at ?? null,
    },
    traders: { mauricio, rafael, ines, tomas },
    approvals,
    overview: {
      activeCount: activeWorkers.length,
      pendingApprovals,
      openPositions: openPositions.length,
      riskLevel,
      totalRuns,
      passedRuns,
      pausedAccounts,
    },
    warnings,
  }
}
