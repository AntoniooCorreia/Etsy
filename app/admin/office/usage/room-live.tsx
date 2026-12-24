'use client'

import {
  PERIOD_LABEL,
  PROVIDER_LABEL,
  USAGE_SERVER_CACHE_MS,
  apiUsageSplit,
  cellsFor,
  formatAgeSeconds,
  formatCountdownSeconds,
  formatLisbonClock,
  formatLisbonDateTimeSeconds,
  measureText,
  nextLisbonMidnight,
  toLisbonInput,
  type ApiUsage,
  type UsageLiveSnapshot,
  type UsageProvider,
  type UsageRecord,
} from '@/lib/usage-shared'
import { AluraPanel } from './alura'
import { ManualCell, by, whenY } from './parts'
import { useUsageLive, type UsageLink } from './use-usage-live'

const CACHE_SEC = Math.round(USAGE_SERVER_CACHE_MS / 1000)

const STATUS_COPY: Record<UsageLink, string> = {
  ligado: `Ao vivo (sem IA) · relógio ao segundo · dados relidos a cada ~${CACHE_SEC} s no servidor`,
  pausa: 'Em pausa enquanto o separador está escondido',
  falha: 'Sem ligação ao servidor — os valores ficam visíveis e volto a tentar sozinho',
  sem_sessao: 'A sessão terminou — entra outra vez para retomar a atualização',
}

/** Sala Usage ao vivo: polling leve da nossa BD (sem IA, sem router.refresh) e relógio/idades ao segundo. */
export function UsageRoomLive({ initial }: { initial: UsageLiveSnapshot }) {
  const { snapshot, link, nowMs } = useUsageLive(initial, { includeHistory: true })
  const nowDate = new Date(nowMs)
  // atualiza o max do input datetime-local apenas ao minuto para manter o DOM estável
  const nowInput = toLisbonInput(new Date(Math.floor(nowMs / 60_000) * 60_000))
  const serverTs = Date.parse(snapshot.serverNow)
  const serverClock = Number.isNaN(serverTs) ? '—' : formatLisbonClock(serverTs)

  return (
    <>
      <section className="usage-live-banner" aria-live="polite" data-link={link}>
        <div className="usage-live-banner-row">
          <i className={`usage-live-dot ${link === 'ligado' ? 'on' : link === 'pausa' ? 'paused' : 'bad'}`} aria-hidden />
          <span className="usage-live-banner-main">
            <strong>{STATUS_COPY[link]}</strong>
            {' · '}Última leitura do servidor: <b className="usage-tabular">{serverClock}</b> (<span className="usage-tabular">{formatAgeSeconds(snapshot.serverNow, nowMs)}</span>)
            {' · '}Relógio (Lisboa): <b className="usage-tabular">{formatLisbonClock(nowMs)}</b>
          </span>
        </div>
        <p className="muted usage-live-banner-note">
          Nenhum modelo de IA é chamado aqui: relógio e idades ao segundo no browser, e dados relidos a cada ~{CACHE_SEC} s na nossa base de dados.
          O contador da API do Gemini usada por esta app é automático; Muse, Claude, Antigravity e Alura atualizam quando entra uma leitura nova (via Sala ou formulário).
        </p>
      </section>

      {snapshot.recordsError && !snapshot.records && (
        <div className="alert error">Não consegui ler os registos manuais. Isto não quer dizer que não existam.</div>
      )}

      <Provider
        title="Muse"
        about="Janela semanal. Atualiza quando entra uma leitura nova (via Sala ou formulário)."
        provider="muse"
        records={snapshot.records}
        nowDate={nowDate}
        nowMs={nowMs}
        nowInput={nowInput}
      />
      <Provider
        title="Claude"
        about="Subscrição do Claude.ai (janela de 5 horas e semanal). Atualiza quando entra uma leitura nova (via Sala ou formulário)."
        provider="claude"
        records={snapshot.records}
        nowDate={nowDate}
        nowMs={nowMs}
        nowInput={nowInput}
      />
      <Provider
        title="Gemini / Antigravity"
        about="Subscrição do Google usada no Antigravity (janela de 5 horas e semanal). Os números vêm de «agy usage» via Sala ou formulário."
        provider="antigravity_gemini"
        records={snapshot.records}
        nowDate={nowDate}
        nowMs={nowMs}
        nowInput={nowInput}
      >
        <h3>{PROVIDER_LABEL.antigravity_outros}</h3>
        {snapshot.records && <Cells provider="antigravity_outros" records={snapshot.records} nowDate={nowDate} nowMs={nowMs} nowInput={nowInput} />}
        <h3>API do Gemini usada por esta app</h3>
        <p className="muted">
          Contador automático da própria app (reuniões, presença e tarefas, com as falhadas). É outra quota: não entra na do Antigravity.
        </p>
        {snapshot.api ? <ApiCells api={snapshot.api} nowMs={nowMs} /> : <p className="bad-text">Não consegui ler o contador de chamadas.</p>}
      </Provider>

      <AluraPanel alura={snapshot.alura} error={snapshot.aluraError} nowMs={nowMs} />

      <section className="panel">
        <header>
          <h2>Últimos registos manuais</h2>
        </header>
        <div className="body">
          {snapshot.historyError || !snapshot.history ? (
            <p className="bad-text">Não consegui ler o histórico.</p>
          ) : snapshot.history.length === 0 ? (
            <p className="muted">Ainda não há registos.</p>
          ) : (
            <ul className="usage-history">
              {snapshot.history.map((r) => (
                <li key={r.id}>
                  <b>
                    {PROVIDER_LABEL[r.provider]} · {PERIOD_LABEL[r.period]}:{' '}
                    {r.pct === null ? 'anulado' : measureText({ measure: r.measure, pct: Number(r.pct) })}
                  </b>
                  <small>
                    Visto {whenY(r.observed_at)} (<span className="usage-tabular">{formatAgeSeconds(r.observed_at, nowMs)}</span>) · fonte: {r.source} · registado por {by(r.recorded_by)}{' '}
                    {whenY(r.created_at)}
                    {r.note ? ` · ${r.note}` : ''}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="muted usage-rules">
        Quando uma janela renova, o valor anterior deixa de ser mostrado como atual e passa a «a aguardar leitura» até entrar uma leitura nova. Registos dentro da janela mantêm o valor com a idade da última leitura ao segundo.
      </p>
    </>
  )
}

function Provider({
  title,
  about,
  provider,
  records,
  nowDate,
  nowMs,
  nowInput,
  children,
}: {
  title: string
  about: string
  provider: UsageProvider
  records: UsageRecord[] | null
  nowDate: Date
  nowMs: number
  nowInput: string
  children?: React.ReactNode
}) {
  return (
    <section className="panel usage-provider">
      <header>
        <h2>{title}</h2>
      </header>
      <div className="body">
        <p className="muted">{about}</p>
        {records && <Cells provider={provider} records={records} nowDate={nowDate} nowMs={nowMs} nowInput={nowInput} />}
        {children}
      </div>
    </section>
  )
}

function Cells({
  provider,
  records,
  nowDate,
  nowMs,
  nowInput,
}: {
  provider: UsageProvider
  records: UsageRecord[]
  nowDate: Date
  nowMs: number
  nowInput: string
}) {
  return (
    <div className="usage-cells">
      {cellsFor(records, provider, nowDate).map((c) => (
        <ManualCell key={c.period} provider={provider} cell={c} nowMs={nowMs} nowInput={nowInput} />
      ))}
    </div>
  )
}

function ApiCells({ api, nowMs }: { api: ApiUsage; nowMs: number }) {
  const usedBar = api.dayCap > 0 ? Math.min(100, (api.day / api.dayCap) * 100) : null
  const midnightCountdown = formatCountdownSeconds(nextLisbonMidnight(nowMs), nowMs)
  const auto = <span className="usage-tag auto">Automático</span>
  const src = (
    <dl>
      <div>
        <dt>Fonte</dt>
        <dd>contador da app (shop.gemini_calls)</dd>
      </div>
      <div>
        <dt>Lido</dt>
        <dd>
          <span className="usage-tabular">{formatLisbonDateTimeSeconds(api.readAt)}</span> ·{' '}
          <strong className="usage-live-age usage-tabular">lido {formatAgeSeconds(api.readAt, nowMs)}</strong>
        </dd>
      </div>
    </dl>
  )

  const renderSplit = (period: '5h' | 'diario' | 'semanal') => {
    const split = apiUsageSplit(api, period)
    return (
      <div className="usage-split">
        <div className="usage-side">
          <span className="usage-side-label">Usado</span>
          <strong className="usage-side-val usage-tabular">{split.used.text}</strong>
          <small className="usage-side-note">{split.used.note ?? 'contador automático'}</small>
        </div>
        <div className={`usage-side ${split.remaining.empty ? 'is-empty' : ''}`}>
          <span className="usage-side-label">Restante</span>
          <strong className="usage-side-val usage-tabular">{split.remaining.text}</strong>
          <small className="usage-side-note">{split.remaining.derived ? (split.remaining.note ?? 'derivado') : 'a app não tem teto nesta janela'}</small>
        </div>
      </div>
    )
  }

  return (
    <div className="usage-cells">
      <article className="usage-cell">
        <header>
          <h4>Últimas 5 horas</h4>
          {auto}
        </header>
        {renderSplit('5h')}
        {src}
      </article>
      <article className="usage-cell">
        <header>
          <h4>Diário</h4>
          {auto}
        </header>
        {renderSplit('diario')}
        {usedBar !== null && (
          <div className="usage-bar" aria-hidden>
            <i style={{ width: `${usedBar}%` }} />
          </div>
        )}
        <dl>
          <div>
            <dt>Renova</dt>
            <dd>
              à meia-noite de Lisboa (teto da app, não da Google) ·{' '}
              <strong className="usage-live-countdown usage-tabular">{midnightCountdown.text}</strong>
            </dd>
          </div>
        </dl>
        {src}
      </article>
      <article className="usage-cell">
        <header>
          <h4>Últimos 7 dias</h4>
          {auto}
        </header>
        {renderSplit('semanal')}
        {src}
      </article>
    </div>
  )
}
