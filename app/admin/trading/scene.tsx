'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'
import {
  APPROVAL_DECISION_LABEL,
  TRADER_IDS,
  TRADER_META,
  TRADER_STATE_LABEL,
  type ApprovalItem,
  type TraderId,
  type TradingSnapshot,
  type WorkerTraderId,
} from '@/lib/trading-activity-shared'
import type { TradingQuality } from './trading3d'
import { useTradingLive, type TradingLinkState } from './use-trading-live'

const Trading3D = dynamic(() => import('./trading3d'), {
  ssr: false,
  loading: () => <div className="td-3d td-3d-loading">A montar o piso de trading em 3D…</div>,
})

const QUALITY_KEY = 'trading-quality'
const QUALITIES: [TradingQuality, string][] = [
  ['auto', 'Auto'],
  ['alta', 'Alta'],
  ['media', 'Média'],
  ['baixa', 'Baixa'],
]

const WORKER_IDS: readonly WorkerTraderId[] = ['tomas', 'rafael', 'ines']

const LINK_LABEL: Record<TradingLinkState, string> = {
  ao_vivo: 'Ao vivo · Claude Auto trading',
  a_atualizar: 'A sincronizar…',
  espera: 'Em espera (mexe na página)',
  falha: 'Feed indisponível · a tentar de novo',
}

const SPACES = [
  {
    id: 'descanso',
    name: 'Sala de descanso com jogos',
    sub: 'Sofá · Consola & TV · Ping-pong · Pufes',
    desc: 'Onde os traders descansam quando não há sessão NQ ativa nem testes em curso.',
    color: '#38bdf8',
  },
  {
    id: 'cozinha',
    name: 'Cozinha',
    sub: 'Bancada · Espresso · Frigorífico · Ilha',
    desc: 'Pausa rápida entre ciclos de monitorização de risco e backtesting.',
    color: '#f59e0b',
  },
  {
    id: 'reunioes',
    name: 'Sala de reuniões pós-teste',
    sub: 'Mesa 6 lugares · Ecrã de resultados · Quadro branco',
    desc: 'Quando o Maurício convoca revisão pós-teste, os 4 avatares reúnem-se aqui para aprovar ou cortar.',
    color: '#67e8f9',
  },
] as const

const fmtClock = (iso: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Lisbon' })
}

const fmtShortDate = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })
}

function ApprovalCard({
  item,
  busy,
  onDecide,
}: {
  item: ApprovalItem
  busy: boolean
  onDecide: (id: string, d: 'aprovado' | 'cortado' | 'revisao', note?: string) => void
}) {
  const [note, setNote] = useState(item.decisionNote ?? '')
  const owner = TRADER_META[item.owner]
  return (
    <article className={`td-appr td-appr-${item.decision}`} style={{ ['--accent' as string]: owner.accent }}>
      <div className="td-appr-head">
        <span className="td-appr-owner">
          <i /> {owner.name} · {item.kind}
        </span>
        <span className={`td-appr-pill d-${item.decision}`}>{APPROVAL_DECISION_LABEL[item.decision]}</span>
      </div>
      <h4>{item.title}</h4>
      <p className="td-appr-summary">{item.summary}</p>
      {item.metrics && <p className="td-appr-metrics">{item.metrics}</p>}
      {item.decisionNote && item.decision !== 'pendente' && (
        <p className="td-appr-note">
          Nota ({item.decisionBy ?? 'mauricio'}): {item.decisionNote}
        </p>
      )}
      <div className="td-appr-actions">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Nota opcional do Maurício…"
          aria-label={`Nota de decisão para ${item.title}`}
          disabled={busy}
        />
        <div className="td-appr-btns">
          <button type="button" className="td-btn-ok" disabled={busy} onClick={() => onDecide(item.id, 'aprovado', note)}>
            Aprovar
          </button>
          <button type="button" className="td-btn-rev" disabled={busy} onClick={() => onDecide(item.id, 'revisao', note)}>
            Revisão
          </button>
          <button type="button" className="td-btn-cut" disabled={busy} onClick={() => onDecide(item.id, 'cortado', note)}>
            Cortar
          </button>
        </div>
      </div>
    </article>
  )
}

export function TradingScene({ initial }: { initial: TradingSnapshot }) {
  const { data, link, busyId, actionError, refresh, decide, toggleMeeting } = useTradingLive(initial)
  const [quality, setQuality] = useState<TradingQuality>('auto')
  const [selected, setSelected] = useState<TraderId>('mauricio')

  useEffect(() => {
    const saved = localStorage.getItem(QUALITY_KEY) as TradingQuality | null
    if (saved && QUALITIES.some(([k]) => k === saved)) setQuality(saved)
  }, [])

  const pickQ = (q: TradingQuality) => {
    localStorage.setItem(QUALITY_KEY, q)
    setQuality(q)
  }

  const handleSelect = useCallback((id: TraderId) => {
    setSelected(id)
  }, [])

  const activeTrader = data.traders[selected]
  const inMeeting = data.traders.mauricio.state === 'em_reuniao'

  return (
    <>
      <section className="td-stage-wrap" aria-label="Piso Trading em 3D ligado ao Claude Auto trading">
        <div className="td-stage-bar">
          <div className="td-chips" role="tablist" aria-label="Equipa do piso Trading">
            {TRADER_IDS.map((id) => {
              const tr = data.traders[id]
              const isSel = selected === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isSel}
                  className={`td-chip td-chip-btn st-${tr.state}${isSel ? ' on' : ''}`}
                  style={{ ['--accent' as string]: tr.accent }}
                  onClick={() => handleSelect(id)}
                >
                  <i />
                  <b>{tr.name}</b>
                  <span className="td-chip-role">{tr.role}</span>
                  <span className="td-chip-state">{TRADER_STATE_LABEL[tr.state]}</span>
                </button>
              )
            })}
          </div>
          <div className="td-stage-actions">
            {data.market.price !== null && (
              <span className="td-ticker" title="Cotação em tempo real lida do Bottrading">
                <b>{data.market.symbol}</b> {data.market.price.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}
                {data.market.status ? ` · ${data.market.status}` : ''}
              </span>
            )}
            <span className={`td-live-pill l-${link}`} title={data.sourceLabel}>
              <i /> {LINK_LABEL[link]}
              {data.lastSyncAt ? ` · ${fmtClock(data.lastSyncAt)}` : ''}
            </span>
            <button type="button" className="td-refresh-btn" onClick={() => void refresh()} disabled={link === 'a_atualizar'}>
              Atualizar
            </button>
            <label className="td-quality">
              Qualidade
              <select value={quality} onChange={(e) => pickQ(e.target.value as TradingQuality)}>
                {QUALITIES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {data.warnings.length > 0 && (
          <p className="td-warn" role="status">
            {data.warnings.join(' ')}
          </p>
        )}

        <Trading3D snapshot={data} quality={quality} selected={selected} onSelect={handleSelect} />
      </section>

      {/* Painel vivo da pessoa selecionada (por defeito Maurício: vê todos e aprova) */}
      <section
        id="supervisao"
        className={`td-command${selected === 'mauricio' ? ' is-boss' : ''}`}
        style={{ ['--accent' as string]: activeTrader.accent }}
        aria-label={`Atividade ao vivo de ${activeTrader.name}`}
      >
        <header className="td-cmd-head">
          <div>
            <div className="td-cmd-kicker">
              <span className={`td-state-dot st-${activeTrader.state}`} />
              <span>{TRADER_STATE_LABEL[activeTrader.state]}</span>
              <span>·</span>
              <span>{activeTrader.source === 'claude_autotrading' ? 'Claude Auto trading' : 'Bottrading automático'}</span>
              {activeTrader.updatedAt && (
                <>
                  <span>·</span>
                  <span>Atualizado {fmtShortDate(activeTrader.updatedAt)}</span>
                </>
              )}
            </div>
            <h2>
              {activeTrader.name} — {activeTrader.role}
            </h2>
            <p className="td-cmd-headline">{activeTrader.headline}</p>
            <p className="td-cmd-detail">{activeTrader.detail}</p>
          </div>

          <div className="td-cmd-controls">
            {selected !== 'mauricio' && (
              <button type="button" className="td-btn-ghost" onClick={() => handleSelect('mauricio')}>
                ← Maurício (vê todos)
              </button>
            )}
            <button
              type="button"
              className={`td-btn-meet${inMeeting ? ' on' : ''}`}
              disabled={busyId === '__reuniao__'}
              onClick={() => void toggleMeeting(!inMeeting)}
            >
              {inMeeting ? 'Terminar reunião pós-teste' : 'Chamar reunião pós-teste'}
            </button>
          </div>
        </header>

        {actionError && (
          <p className="td-error" role="alert">
            {actionError}
          </p>
        )}

        <div className="td-metrics-row">
          {activeTrader.metrics.map((m) => (
            <div key={m.label} className={`td-metric tone-${m.tone ?? 'info'}`}>
              <span>{m.label}</span>
              <strong>{m.value}</strong>
            </div>
          ))}
        </div>

        {selected === 'mauricio' ? (
          <div className="td-mauricio-grid">
            <div className="td-watch-col">
              <div className="td-subhead">
                <h3>Maurício vê todos em tempo real</h3>
                <span>{data.overview.activeCount}/3 ativos</span>
              </div>
              <div className="td-watch-list">
                {WORKER_IDS.map((wid) => {
                  const w = data.traders[wid]
                  return (
                    <article key={wid} className="td-watch-card" style={{ ['--accent' as string]: w.accent }}>
                      <div className="td-watch-top">
                        <div>
                          <span className={`td-state-dot st-${w.state}`} />
                          <b>{w.name}</b>
                          <small>{w.role}</small>
                        </div>
                        <button type="button" className="td-link-btn" onClick={() => handleSelect(wid)}>
                          Ver detalhe →
                        </button>
                      </div>
                      <p className="td-watch-hl">{w.headline}</p>
                      <p className="td-watch-det">{w.detail}</p>
                      <div className="td-watch-kpis">
                        {w.metrics.slice(0, 3).map((m) => (
                          <span key={m.label} className={`tone-${m.tone ?? 'info'}`}>
                            {m.label}: <b>{m.value}</b>
                          </span>
                        ))}
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>

            <div className="td-appr-col">
              <div className="td-subhead">
                <h3>Fila de aprovações do Maurício</h3>
                <span>{data.overview.pendingApprovals} por aprovar</span>
              </div>
              {data.approvals.length === 0 ? (
                <p className="td-empty">Sem candidatas ou alertas na fila neste momento.</p>
              ) : (
                <div className="td-appr-list">
                  {data.approvals.map((item) => (
                    <ApprovalCard
                      key={item.id}
                      item={item}
                      busy={busyId === item.id}
                      onDecide={(id, d, note) => void decide(id, d, note)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="td-feed-wrap">
            <div className="td-subhead">
              <h3>Atividade detalhada · {activeTrader.name}</h3>
              <span>{activeTrader.items.length} registos</span>
            </div>
            {activeTrader.items.length === 0 ? (
              <p className="td-empty">Sem registos recentes para este posto.</p>
            ) : (
              <ul className="td-feed">
                {activeTrader.items.map((it) => (
                  <li key={it.id} className={`td-feed-item st-${it.status}`}>
                    <div className="td-feed-top">
                      <b>{it.title}</b>
                      <div className="td-feed-meta">
                        {it.meta && <span>{it.meta}</span>}
                        {it.at && <time>{fmtShortDate(it.at)}</time>}
                      </div>
                    </div>
                    <p>{it.summary}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Diretório ao vivo da equipa e salas */}
      <section id="piso" className="td-directory" aria-label="Equipa e salas do piso de trading">
        <div className="td-dir-grid">
          {TRADER_IDS.map((id) => {
            const meta = TRADER_META[id]
            const live = data.traders[id]
            return (
              <article
                key={id}
                className={`td-room${meta.boss ? ' td-boss' : ''}${selected === id ? ' td-room-selected' : ''}`}
                style={{ ['--accent' as string]: meta.accent }}
              >
                <div className="td-room-top">
                  <i className={`td-dot st-${live.state}`} aria-hidden />
                  <span className="td-tag">{meta.tag}</span>
                  <span className="td-room-state">{TRADER_STATE_LABEL[live.state]}</span>
                </div>
                <h2>{meta.name}</h2>
                <p className="td-role">{meta.fullRole}</p>
                <p className="td-room-live">{live.headline}</p>
                <button type="button" className="td-room-open" onClick={() => handleSelect(id)}>
                  Abrir posto de {meta.name} →
                </button>
              </article>
            )
          })}
        </div>
        <div className="td-spaces-grid">
          {SPACES.map((s) => (
            <article key={s.id} id={s.id === 'reunioes' ? 'reunioes' : undefined} className="td-room td-space" style={{ ['--accent' as string]: s.color }}>
              <div className="td-room-top">
                <i className="td-dot" aria-hidden />
                <span className="td-sub">{s.sub}</span>
              </div>
              <h2>{s.name}</h2>
              <p>{s.desc}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}
