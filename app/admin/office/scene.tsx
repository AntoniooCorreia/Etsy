'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { AGENTS, AUTHOR_LABEL, STATE_LABEL, type Agent, type ShownPresence } from '@/lib/team-shared'
import { bubbleText, fmtEur, fmtNum } from './helpers'
import { Avatar } from './avatars'
import { DESKS, FLOOR, KPI_WALL, ROOMS, daylight, pathBetween, targetFor, type RoomId, type Vec } from './layout-map'
import type { OfficeData } from './types'

/** A cena 3D só é descarregada quando é mesmo usada (o three.js não entra no resto do painel). */
const Office3D = dynamic(() => import('./office3d'), { ssr: false, loading: () => <div className="office-loading">A montar o escritório…</div> })

type Mode = '3d' | '2d'
const PREF_KEY = 'office-view'
const QUALITY_KEY = 'office-quality'
type Quality = 'auto' | 'alta' | 'media' | 'baixa'
const QUALITIES: [Quality, string][] = [['auto', 'Auto'], ['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']]

/** 2D no telemóvel, com "menos movimento", sem WebGL ou em máquinas fracas; o António pode trocar à mão. */
function autoMode(): Mode {
  if (typeof window === 'undefined') return '2d'
  if (window.matchMedia('(max-width: 760px)').matches) return '2d'
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return '2d'
  const nav = navigator as Navigator & { deviceMemory?: number }
  if ((nav.hardwareConcurrency ?? 8) < 4 || (nav.deviceMemory ?? 8) < 4) return '2d'
  try {
    const c = document.createElement('canvas')
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) return '2d'
  } catch {
    return '2d'
  }
  return '3d'
}

export function OfficeScene({ data }: { data: OfficeData }) {
  const [mode, setMode] = useState<Mode | null>(null)
  const [quality, setQuality] = useState<Quality>('auto')
  useEffect(() => {
    const saved = localStorage.getItem(PREF_KEY) as Mode | null
    setMode(saved === '2d' || saved === '3d' ? saved : autoMode())
    const q = localStorage.getItem(QUALITY_KEY) as Quality | null
    if (q && QUALITIES.some(([k]) => k === q)) setQuality(q)
  }, [])
  const pickQ = (q: Quality) => {
    localStorage.setItem(QUALITY_KEY, q)
    setQuality(q)
  }
  const pick = (m: Mode) => {
    localStorage.setItem(PREF_KEY, m)
    setMode(m)
  }

  return (
    <section className="office-wrap">
      <div className="office-bar">
        <div className="legend">
          {data.presence.map((p) => (
            <span key={p.agent} className={`chip s-${p.signal === 'vivo' ? p.state : 'off'}`}>
              <i /> {AUTHOR_LABEL[p.agent]} · {p.signal === 'vivo' ? STATE_LABEL[p.state] : p.signal === 'nunca' ? 'sem estado' : 'sem sinal'}
            </span>
          ))}
        </div>
        {mode === '3d' && (
          <label className="quality">
            Qualidade
            <select value={quality} onChange={(e) => pickQ(e.target.value as Quality)}>
              {QUALITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        )}
        <div className="seg" role="group" aria-label="Vista">
          <button className={mode === '3d' ? 'on' : ''} onClick={() => pick('3d')}>3D</button>
          <button className={mode === '2d' ? 'on' : ''} onClick={() => pick('2d')}>2D</button>
        </div>
      </div>
      {mode === null ? <div className="office-loading" /> : mode === '3d' ? <Office3D data={data} quality={quality} /> : <Office2D data={data} />}
    </section>
  )
}

/* ---------------------------------- 2D ---------------------------------- */

const W = FLOOR.maxX - FLOOR.minX
const H = FLOOR.maxZ - FLOOR.minZ
const px = (v: Vec) => ({ left: `${((v.x - FLOOR.minX) / W) * 100}%`, top: `${((v.z - FLOOR.minZ) / H) * 100}%` })
const SPEED = 4 // unidades por segundo

/** Faz o avatar andar ponto a ponto pelo caminho (corredor e portas) até ao destino. */
function useWalk(target: Vec): { pos: Vec; ms: number; walking: boolean } {
  const [pos, setPos] = useState<Vec>(target)
  const [ms, setMs] = useState(0)
  const [walking, setWalking] = useState(false)
  const cur = useRef<Vec>(target)
  useEffect(() => {
    const path = pathBetween(cur.current, target).slice(1)
    if (!path.length) return
    let cancelled = false
    const timers: ReturnType<typeof setTimeout>[] = []
    let t = 0
    setWalking(true)
    for (const p of path) {
      const from = cur.current
      const d = Math.hypot(p.x - from.x, p.z - from.z)
      const dur = Math.max(150, (d / SPEED) * 1000)
      timers.push(
        setTimeout(() => {
          if (cancelled) return
          setMs(dur)
          setPos(p)
        }, t),
      )
      t += dur
      cur.current = p
    }
    timers.push(setTimeout(() => !cancelled && setWalking(false), t))
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
    }
  }, [target.x, target.z]) // eslint-disable-line react-hooks/exhaustive-deps
  return { pos, ms, walking }
}

function Walker({ p, data }: { p: ShownPresence; data: OfficeData }) {
  const t = targetFor(p.agent, p.state)
  const { pos, ms, walking } = useWalk(t.pos)
  const live = p.signal === 'vivo' && data.tokens[p.agent]
  return (
    <div
      className={`walker ${walking ? 'walking' : 'seated'} ${p.state === 'a_trabalhar' || p.state === 'a_rever' ? 'typing' : ''}`}
      style={{ ...px(pos), transition: `left ${ms}ms linear, top ${ms}ms linear` }}
    >
      <div className={`bubble ${live ? '' : 'off'}`}>{bubbleText(p, data)}</div>
      <Avatar agent={p.agent} size={48} dim={!live} />
      <span className="walker-name">{AUTHOR_LABEL[p.agent]}</span>
    </div>
  )
}

function Office2D({ data }: { data: OfficeData }) {
  const light = daylight(new Date(data.now))
  const on = (a: Agent) => {
    const p = data.presence.find((x) => x.agent === a)
    return !!p && p.signal === 'vivo' && (p.state === 'a_trabalhar' || p.state === 'a_rever')
  }
  return (
    <>
    <div className="floor2d" style={{ ['--night' as string]: String(1 - light) }} aria-label="Planta do escritório">
      {(Object.keys(ROOMS) as RoomId[]).map((id) => {
        const r = ROOMS[id]
        return (
          <div
            key={id}
            className={`room2d r-${id}`}
            style={{ ...px({ x: r.x0, z: r.z0 }), width: `${((r.x1 - r.x0) / W) * 100}%`, height: `${((r.z1 - r.z0) / H) * 100}%`, background: r.floor }}
          >
            <span className="room-label"><b>{r.label}</b> {r.sub}</span>
          </div>
        )
      })}
      {AGENTS.map((a) => (
        <div key={a} className={`desk2d ${on(a) ? 'on' : ''}`} style={px(DESKS[a].screen)}><i /></div>
      ))}
      <div className="table2d" style={{ ...px({ x: -1.6, z: 3.5 }), width: `${(3.2 / W) * 100}%`, height: `${(2 / H) * 100}%` }} />
      <div className="sofa2d" style={{ ...px({ x: 6, z: 6.6 }), width: `${(4 / W) * 100}%`, height: `${(1 / H) * 100}%` }} />
      <div className="coffee2d" style={px({ x: 11, z: 2 })}>☕</div>
      <div className="kpi2d" style={{ ...px({ x: KPI_WALL.x + 0.4, z: KPI_WALL.z0 }), height: `${((KPI_WALL.z1 - KPI_WALL.z0) / H) * 100}%` }}>
        {data.kpis ? (
          <>
            <div><small>Vendas 30d</small><b>{fmtNum(data.kpis.sales30)}</b></div>
            <div><small>Receita 30d</small><b>{fmtEur(data.kpis.revenue30)}</b></div>
            <div><small>Views 7d</small><b>{fmtNum(data.kpis.views7)}</b></div>
            <div><small>Anúncios ativos</small><b>{fmtNum(data.kpis.active)}</b></div>
          </>
        ) : (
          <div><small>KPIs</small><b>sem dados</b></div>
        )}
      </div>
      {data.presence.map((p) => (
        <Walker key={p.agent} p={p} data={data} />
      ))}
      <div className="night-veil" />
    </div>
    <ul className="status2d">
      {data.presence.map((p) => (
        <li key={p.agent}><b>{AUTHOR_LABEL[p.agent]}</b> {bubbleText(p, data)}</li>
      ))}
    </ul>
    </>
  )
}
