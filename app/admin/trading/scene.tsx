'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { requestElevatorRide } from '../elevator-bus'
import type { TradingQuality } from './trading3d'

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

const TEAM_CHIPS = [
  { name: 'Maurício', role: 'Coordenador', color: '#fbbf24' },
  { name: 'Rafael', role: 'NQ/ES', color: '#22d3ee' },
  { name: 'Inês', role: 'Risco & Prop', color: '#f472b6' },
  { name: 'Tomás', role: 'Backtesting', color: '#a3e635' },
]

export function TradingScene() {
  const [quality, setQuality] = useState<TradingQuality>('auto')

  useEffect(() => {
    const saved = localStorage.getItem(QUALITY_KEY) as TradingQuality | null
    if (saved && QUALITIES.some(([k]) => k === saved)) setQuality(saved)
  }, [])

  const pickQ = (q: TradingQuality) => {
    localStorage.setItem(QUALITY_KEY, q)
    setQuality(q)
  }

  return (
    <section className="td-stage-wrap" aria-label="Piso Trading em 3D">
      <div className="td-stage-bar">
        <div className="td-chips">
          {TEAM_CHIPS.map((m) => (
            <span key={m.name} className="td-chip">
              <i style={{ background: m.color }} />
              <b>{m.name}</b> · {m.role}
            </span>
          ))}
        </div>
        <div className="td-stage-actions">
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
          <button type="button" className="td-elev-shortcut" onClick={() => requestElevatorRide('trading')}>
            ▼ Descer ao Etsy
          </button>
        </div>
      </div>
      <Trading3D quality={quality} />
    </section>
  )
}
