'use client'

import Link from 'next/link'
import {
  PERIOD_SHORT,
  PROVIDER_LABEL,
  USAGE_PROVIDERS,
  USAGE_SERVER_CACHE_MS,
  apiUsageSplit,
  cellsFor,
  formatAgeSeconds,
  formatCountdownSeconds,
  formatLisbonClock,
  measureText,
  nextLisbonMidnight,
  usageSplit,
  type UsageLiveSnapshot,
} from '@/lib/usage-shared'
import { AluraRow } from './alura'
import { useUsageLive, type UsageLink } from './use-usage-live'

const CACHE_SEC = Math.round(USAGE_SERVER_CACHE_MS / 1000)

const LINK_LABEL: Record<UsageLink, string> = {
  ligado: `Ao vivo (sem IA) · relógio ao segundo · dados relidos a cada ~${CACHE_SEC} s no servidor`,
  pausa: 'Em pausa (separador escondido)',
  falha: 'Sem ligação ao servidor — a tentar de novo',
  sem_sessao: 'Sessão terminada — entra outra vez para retomar',
}

/** Cartão do Office com usado/restante separados, polling leve sem IA e relógio/idades ao segundo. */
export function UsageCard({ initial }: { initial: UsageLiveSnapshot }) {
  const { snapshot, link, nowMs } = useUsageLive(initial)
  const nowDate = new Date(nowMs)
  const serverReadTs = Date.parse(snapshot.serverNow)
  const serverClock = Number.isNaN(serverReadTs) ? '—' : formatLisbonClock(serverReadTs)
  const serverAge = formatAgeSeconds(snapshot.serverNow, nowMs)
  const localClock = formatLisbonClock(nowMs)
  const apiMidnight = nextLisbonMidnight(nowMs)
  const apiCountdown = formatCountdownSeconds(apiMidnight, nowMs)

  return (
    <Link href="/admin/office/usage" className="usage-card">
      <span className="usage-card-head">
        <b>Usage</b>
        <span className="usage-card-open">Abrir a sala →</span>
      </span>
      <span className="usage-live-line" data-link={link}>
        <i className={`usage-live-dot ${link === 'ligado' ? 'on' : link === 'pausa' ? 'paused' : 'bad'}`} aria-hidden />
        <span>
          <strong>{LINK_LABEL[link]}</strong>
          {' · '}Última leitura do servidor: <b className="usage-tabular">{serverClock}</b> (<span className="usage-tabular">{serverAge}</span>)
          {' · '}Agora: <b className="usage-tabular">{localClock}</b>
        </span>
      </span>
      <span className="usage-card-honest">
        A API do Gemini (app) é automática; Muse, Claude, Antigravity e Alura mostram a última leitura, com a hora.
      </span>

      <span className="usage-card-rows">
        {snapshot.recordsError && !snapshot.records ? (
          <span className="bad-text">Não consegui ler os registos de uso.</span>
        ) : (
          USAGE_PROVIDERS.map((p) => {
            const cells = cellsFor(snapshot.records ?? [], p, nowDate)
            return (
              <span key={p} className="usage-card-row">
                <span className="usage-card-who">
                  <b>{PROVIDER_LABEL[p]}</b>
                  <span className="usage-tag manual">Registo</span>
                </span>
                {cells.map((c) => {
                  const split = usageSplit(c)
                  const isWaiting = c.state === 'aguardar'
                  const renewed = c.state === 'aguardar' ? c.lastRecord : undefined
                  const countdown =
                    c.state === 'manual' && c.record.resets_at
                      ? formatCountdownSeconds(c.record.resets_at, nowMs)
                      : renewed?.resets_at
                        ? formatCountdownSeconds(renewed.resets_at, nowMs)
                        : null
                  return (
                    <span key={c.period} className={`usage-card-cell ${isWaiting ? 'none' : ''}`}>
                      <span className="usage-card-period">
                        <small>{PERIOD_SHORT[c.period]}</small>
                      </span>
                      <span className="usage-card-pair">
                        <span>
                          <small>Usado:</small>{' '}
                          <b className="usage-tabular">{split.used.text}</b>
                          {split.used.derived && <i className="usage-deriv"> (derivado)</i>}
                        </span>
                        <span>
                          <small>Restante:</small>{' '}
                          <b className="usage-tabular">{split.remaining.text}</b>
                          {split.remaining.derived && <i className="usage-deriv"> (derivado)</i>}
                        </span>
                      </span>
                      {split.rawNote && <span className="usage-card-meta">{split.rawNote}</span>}
                      {c.state === 'manual' && (
                        <span className="usage-card-meta usage-tabular">
                          última leitura {formatAgeSeconds(c.record.observed_at, nowMs)}
                          {countdown ? ` · ${countdown.text}` : ''}
                        </span>
                      )}
                      {renewed && (
                        <span className="usage-card-meta usage-tabular">
                          {c.state === 'aguardar' && c.why === 'antiga' ? 'valor atual desconhecido · ' : ''}última leitura ({measureText(renewed)}) {formatAgeSeconds(renewed.observed_at, nowMs)}
                          {countdown ? ` · ${countdown.text}` : ''}
                        </span>
                      )}
                    </span>
                  )
                })}
              </span>
            )
          })
        )}

        <span className="usage-card-row">
          <span className="usage-card-who">
            <b>API do Gemini (app)</b>
            <span className="usage-tag auto">Automático</span>
          </span>
          {snapshot.api ? (
            (['5h', 'diario', 'semanal'] as const).map((period) => {
              const split = apiUsageSplit(snapshot.api!, period)
              return (
                <span key={period} className="usage-card-cell">
                  <span className="usage-card-period">
                    <small>{PERIOD_SHORT[period]}</small>
                  </span>
                  <span className="usage-card-pair">
                    <span>
                      <small>Usado:</small> <b className="usage-tabular">{split.used.text}</b>
                    </span>
                    <span>
                      <small>Restante:</small>{' '}
                      <b className="usage-tabular">{split.remaining.text}</b>
                      {split.remaining.derived && <i className="usage-deriv"> (derivado)</i>}
                    </span>
                  </span>
                  <span className="usage-card-meta usage-tabular">
                    lido {formatAgeSeconds(snapshot.api!.readAt, nowMs)}
                    {period === 'diario' ? ` · ${apiCountdown.text}` : ''}
                  </span>
                </span>
              )
            })
          ) : (
            <span className="usage-card-cell none">Não consegui ler o contador da app.</span>
          )}
        </span>
        <AluraRow alura={snapshot.alura} error={snapshot.aluraError} nowMs={nowMs} />
      </span>
    </Link>
  )
}
