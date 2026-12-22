'use client'

import {
  PERIOD_LABEL,
  PROVIDER_LABEL,
  STALE_HOURS,
  USAGE_POLL_MS,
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
import { ManualCell, by, whenY } from './parts'
import { useUsageLive, type UsageLink } from './use-usage-live'

const STATUS_COPY: Record<UsageLink, string> = {
  ligado: `Ao vivo (sem IA) · leitura do servidor a cada ${USAGE_POLL_MS / 1000} s`,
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
          Nenhum modelo de IA é chamado aqui: só leitura leve da nossa própria base de dados e cálculo local ao segundo no browser.
          Apenas o contador da API do Gemini usada por esta app é automático; Muse, Claude e Antigravity são registos manuais e só mudam quando entra um registo novo.
        </p>
      </section>

      {snapshot.recordsError && !snapshot.records && (
        <div className="alert error">Não consegui ler os registos manuais. Isto não quer dizer que não existam.</div>
      )}

      <Provider
        title="Muse"
        about="Não há ligação automática. O número entra à mão e só muda quando há um registo novo."
        provider="muse"
        records={snapshot.records}
        nowDate={nowDate}
        nowMs={nowMs}
        nowInput={nowInput}
      />
      <Provider
        title="Claude"
        about="Subscrição do Claude.ai. A app não tem acesso automático a estes limites; o número é copiado do painel de uso e só muda com registo novo."
        provider="claude"
        records={snapshot.records}
        nowDate={nowDate}
        nowMs={nowMs}
        nowInput={nowInput}
      />
      <Provider
        title="Gemini / Antigravity"
        about="Subscrição do Google usada no Antigravity. O número vem do comando «agy usage» (manual), que só corre no computador onde a conta tem sessão."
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
        Um registo manual fica «desatualizado» quando a janela renova ou quando passam {STALE_HOURS['5h']} h (janela de 5 horas), {STALE_HOURS.diario} h (diário), {STALE_HOURS.semanal} h (semanal) ou{' '}
        {STALE_HOURS.sem_periodo} h (sem período) desde que foi visto.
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
