'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AGENTS, AUTHOR_LABEL, STATE_LABEL, type Agent, type ShownPresence } from '@/lib/team-shared'
import { PERIOD_SHORT } from '@/lib/usage-shared'
import { bubbleText, fmtEur, fmtNum } from './helpers'
import { Avatar } from './avatars'
import { panelId, triggerLabel } from './jobs'
import { JobsPanel } from './jobs-panel'
import { CLAUDE_ART, CLAUDE_PLANTS, CLAUDE_RUGS, CLAUDE_STUDIO, FLOOR, GEMINI_ART, GEMINI_FLOOR_LAMP, GEMINI_PLANTS, GEMINI_RUGS, GEMINI_STUDIO, KPI_WALL, MUSE_PLANTS, MUSE_RUGS, MUSE_STUDIO, ROOMS, USAGE_HREF, USAGE_WALL, daylight, pathBetween, targetFor, type BoxZone, type RoomId, type Vec } from './layout-map'
import type { OfficeData } from './types'
import { REST_MS, restOf, restSlot } from './rest'
import { useTeamLive, type TeamLink } from './use-team-live'
import { requestElevatorRide } from '../elevator-bus'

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

const LINK_TEXT: Record<TeamLink, [string, string]> = {
  a_ligar: ['A ligar…', 'A abrir a ligação em tempo real.'],
  ao_vivo: ['Ao vivo', 'Estados lidos de 15 em 15 s.'],
  falha: ['Sem ligação ao vivo', 'A tentar de novo. Entretanto os estados atualizam de 2 em 2 min.'],
  espera: ['Em espera', 'Sem atividade há 5 minutos: mexe na página para voltar ao tempo real. Entretanto os estados atualizam de 2 em 2 min.'],
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Lisbon' })

/** Turno de descanso: parte da hora do servidor (igual na primeira pintura) e depois segue o relógio do browser. */
function useRestSlot(now: string) {
  const [slot, setSlot] = useState(() => restSlot(Date.parse(now)))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      setSlot(restSlot(Date.now()))
      timer = setTimeout(tick, REST_MS - (Date.now() % REST_MS) + 50)
    }
    tick()
    return () => clearTimeout(timer)
  }, [])
  return slot
}

export function OfficeScene({ data: page }: { data: OfficeData }) {
  const { data, link, at } = useTeamLive(page)
  const slot = useRestSlot(page.now)
  const [mode, setMode] = useState<Mode | null>(null)
  const [quality, setQuality] = useState<Quality>('auto')
  useEffect(() => {
    const saved = localStorage.getItem(PREF_KEY) as Mode | null
    setMode(saved === '2d' || saved === '3d' ? saved : autoMode())
    const q = localStorage.getItem(QUALITY_KEY) as Quality | null
    if (q && QUALITIES.some(([k]) => k === q)) setQuality(q)
  }, [])
  // trabalhos abertos: clicar na frase abre, clicar outra vez fecha, clicar noutra pessoa troca
  const [open, setOpen] = useState<Agent | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const toggle = useCallback((a: Agent, from: HTMLElement) => {
    trigger.current = from
    setOpen((cur) => (cur === a ? null : a))
  }, [])
  const close = () => {
    setOpen(null)
    if (trigger.current?.isConnected) trigger.current.focus()
  }
  const shown = open && data.presence.find((p) => p.agent === open)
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
            <span key={p.agent} className={`chip s-${p.state}`}>
              <i /> {AUTHOR_LABEL[p.agent]} · {p.signal === 'vivo' ? STATE_LABEL[p.state] : 'A descansar'}
            </span>
          ))}
          <span className={`live-pill l-${link}`} title={LINK_TEXT[link][1]}>
            <i /> {LINK_TEXT[link][0]}{link === 'ao_vivo' && at ? ` · ${clock(at)}` : ''}
          </span>
        </div>
        {mode === '3d' && (
          <label className="quality">
            Qualidade
            <select value={quality} onChange={(e) => pickQ(e.target.value as Quality)}>
              {QUALITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        )}
        <a href="#quadro-kpis" className="kpi-jump">Quadro de KPIs</a>
        <div className="seg" role="group" aria-label="Vista">
          <button className={mode === '3d' ? 'on' : ''} onClick={() => pick('3d')}>3D</button>
          <button className={mode === '2d' ? 'on' : ''} onClick={() => pick('2d')}>2D</button>
        </div>
      </div>
      <div className="office-stage">
        {mode === null ? <div className="office-loading" /> : mode === '3d' ? <Office3D data={data} slot={slot} quality={quality} open={open} onPick={toggle} /> : <Office2D data={data} slot={slot} open={open} onPick={toggle} />}
        {mode !== null && <StatusList data={data} slot={slot} open={open} onPick={toggle} />}
        {shown && <JobsPanel agent={shown.agent} bubble={bubbleText(shown, data, slot)} jobs={data.jobs[shown.agent]} onClose={close} />}
      </div>
    </section>
  )
}

/* ---------------------------------- 2D ---------------------------------- */

const W = FLOOR.maxX - FLOOR.minX
const H = FLOOR.maxZ - FLOOR.minZ
const px = (v: Vec) => ({ left: `${((v.x - FLOOR.minX) / W) * 100}%`, top: `${((v.z - FLOOR.minZ) / H) * 100}%` })
const box2d = (b: BoxZone) => ({ ...px({ x: b.x - b.w / 2, z: b.z - b.d / 2 }), width: `${(b.w / W) * 100}%`, height: `${(b.d / H) * 100}%` })
const SPEED = 4 // unidades por segundo

/** Faz o avatar andar ponto a ponto pelo caminho (corredor e portas) até ao destino. */
function useWalk(target: Vec, speed = SPEED): { pos: Vec; ms: number; walking: boolean } {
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
      const dur = Math.max(150, (d / speed) * 1000)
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

const STROLL_SPEED = 1.2
const STROLL_STOP_MS = 2000

type Picking = { slot: number; open: Agent | null; onPick: (a: Agent, from: HTMLElement) => void }

function Walker({ p, data, slot, open, onPick }: { p: ShownPresence; data: OfficeData } & Picking) {
  const resting = p.signal === 'descanso'
  const rest = restOf(p.agent, slot)
  const strolling = resting && rest === 'passeio'
  const [leg, setLeg] = useState(0)
  const t = targetFor(p.agent, p.state, rest, leg)
  const { pos, ms, walking } = useWalk(t.pos, strolling ? STROLL_SPEED : SPEED)
  // passeio: pára um pouco em cada paragem e segue; fica quieto com "menos movimento"
  useEffect(() => {
    if (!strolling || walking || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const timer = setTimeout(() => setLeg((n) => n + 1), STROLL_STOP_MS)
    return () => clearTimeout(timer)
  }, [strolling, walking, leg])
  const live = resting || data.tokens[p.agent]
  const text = bubbleText(p, data, slot)
  return (
    <button
      type="button"
      aria-label={triggerLabel(p.agent, text)}
      aria-expanded={open === p.agent}
      aria-controls={open === p.agent ? panelId : undefined}
      onClick={(e) => onPick(p.agent, e.currentTarget)}
      className={`walker ${walking ? 'walking' : t.seated ? 'seated' : 'standing'} ${resting ? `rest-${rest}` : ''} ${p.state === 'a_trabalhar' || p.state === 'a_rever' ? 'typing' : ''}`}
      style={{ ...px(pos), transition: `left ${ms}ms linear, top ${ms}ms linear` }}
    >
      <span className={`bubble ${live ? '' : 'off'}`}>{text}</span>
      <Avatar agent={p.agent} size={48} dim={!live} />
      <span className="walker-name">{AUTHOR_LABEL[p.agent]}</span>
    </button>
  )
}

/** O gabinete do Muse visto de cima: as mesmas peças, proporções e zonas da cena 3D. */
function MuseStudio2D({ active }: { active: boolean }) {
  const s = MUSE_STUDIO
  return (
    <div aria-hidden="true">
      {MUSE_RUGS.map((r) => (
        <div key={r.id} className="rug2d muse-rug2d" style={{ ...box2d(r), ['--rug-base' as string]: r.base, ['--rug-accent' as string]: r.accent, ['--rug-trim' as string]: r.trim }} />
      ))}
      <div className="muse-window2d" style={box2d(s.lisbonWindow)} />
      <div className="muse-wall2d" style={box2d(s.acousticWall)} />
      <a href="#quadro-kpis" tabIndex={-1} className="muse-chalk2d" style={box2d(s.chalkboard)} title="Quadro de giz KPIs" />
      <div className={`muse-wing2d ${active ? 'on' : ''}`} style={box2d(s.deskWing)}><span className="muse-mb2d" /></div>
      <div className="muse-sofa2d" style={box2d(s.sofa)} />
      <div className="muse-table2d" style={box2d(s.coffeeTable)} />
      <div className="muse-coffee2d" style={box2d(s.coffeeBar)} />
      <div className="lamp2d muse-lamp2d" style={px(s.lamps.floor)} />
      <div className="lamp2d muse-lamp2d" style={px(s.lamps.desk)} />
      {MUSE_PLANTS.map((p) => <div key={p.id} className={`plant2d plant-${p.kind}`} style={{ ...px(p), ['--pot' as string]: p.pot }} />)}
    </div>
  )
}

/** O estúdio de produção do Claude visto de cima: carvalho mel, verde pinho, pedra calcária, argila e bronze. */
function ClaudeStudio2D() {
  const s = CLAUDE_STUDIO
  return (
    <div aria-hidden="true">
      {CLAUDE_RUGS.map((r) => (
        <div key={r.id} className="rug2d claude-rug2d" style={{ ...box2d(r), ['--rug-base' as string]: r.base, ['--rug-accent' as string]: r.accent, ['--rug-trim' as string]: r.trim }} />
      ))}
      <div className="claude-wall2d" style={box2d(s.acousticWall)} />
      {CLAUDE_ART.map((a) => <div key={a.id} className="art2d claude-art2d" style={{ ...px(a), width: `${(a.w / W) * 100}%`, borderColor: a.frame }} />)}
      <div className="claude-shelf2d" style={box2d(s.craftShelf)} />
      <div className="claude-teabar2d" style={box2d(s.teaBar)} />
      <div className="claude-proof2d" style={box2d(s.proofTable)} />
      <div className="claude-daybed2d" style={box2d(s.daybed)} />
      <div className="claude-sidetable2d" style={box2d(s.sideTable)} />
      <div className="claude-console2d" style={box2d(s.entryConsole)} />
      <div className="lamp2d claude-lamp2d" style={px(s.lamps.floor)} />
      <div className="lamp2d claude-lamp2d" style={px(s.lamps.desk)} />
      {CLAUDE_PLANTS.map((p) => <div key={p.id} className={`plant2d plant-${p.kind}`} style={{ ...px(p), ['--pot' as string]: p.pot }} />)}
    </div>
  )
}

/** O ateliê do Gemini visto de cima: as mesmas peças e posições da cena 3D. */
function GeminiStudio2D() {
  const s = GEMINI_STUDIO
  return (
    <div aria-hidden="true">
      {GEMINI_RUGS.map((r) => (
        <div key={r.id} className="rug2d" style={{ ...box2d(r), ['--rug-base' as string]: r.base, ['--rug-accent' as string]: r.accent, ['--rug-trim' as string]: r.trim }} />
      ))}
      <div className="gemini-wall2d" style={box2d(s.acousticWall)} />
      {GEMINI_ART.map((a) => <div key={a.id} className="art2d" style={{ ...px(a), width: `${(a.w / W) * 100}%`, borderColor: a.frame }} />)}
      <div className="lamp2d" style={px(GEMINI_FLOOR_LAMP)} />
      {GEMINI_PLANTS.map((p) => <div key={p.id} className={`plant2d plant-${p.kind}`} style={{ ...px(p), ['--pot' as string]: p.pot }} />)}
      <div className="gemini-wing2d" style={box2d(s.deskWing)} />
      <div className="gemini-credenza2d" style={box2d(s.credenza)} />
      <div className="gemini-bench2d" style={box2d(s.entryBench)} />
      <div className="nook2d" style={px(s.loungeChair)} />
      <div className="pouf2d" style={px(s.ottoman)} />
      <div className="sidetable2d" style={px(s.sideTable)} />
    </div>
  )
}

function Office2D({ data, slot, open, onPick }: { data: OfficeData } & Picking) {
  const light = daylight(new Date(data.now))
  const on = (a: Agent) => {
    const p = data.presence.find((x) => x.agent === a)
    return !!p && p.signal === 'vivo' && (p.state === 'a_trabalhar' || p.state === 'a_rever')
  }
  return (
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
      <MuseStudio2D active={on('muse')} />
      <ClaudeStudio2D />
      <GeminiStudio2D />
      {AGENTS.map((a) => (
        <div
          key={a}
          className={`desk2d desk-${a} ${on(a) ? 'on' : ''}`}
          style={a === 'gemini' ? box2d(GEMINI_STUDIO.deskMain) : a === 'muse' ? box2d(MUSE_STUDIO.deskMain) : box2d(CLAUDE_STUDIO.deskMain)}
        >
          {a === 'muse' ? <><i className="uw-l" /><i className="uw-r" /></> : a === 'claude' ? <><i className="mon-main" /><i className="mon-vert" /></> : <i />}
        </div>
      ))}
      <div className="table2d" style={{ ...px({ x: -1.6, z: 3.5 }), width: `${(3.2 / W) * 100}%`, height: `${(2 / H) * 100}%` }} />
      <div className="sofa2d" style={{ ...px({ x: 6, z: 6.6 }), width: `${(4 / W) * 100}%`, height: `${(1 / H) * 100}%` }} />
      <div className="coffee2d" style={px({ x: 11, z: 2 })}>☕</div>
      <a href="#quadro-kpis" aria-label="Abrir o quadro de KPIs" className="kpi2d" style={{ ...px({ x: KPI_WALL.x + 0.4, z: KPI_WALL.z0 }), height: `${((KPI_WALL.z1 - KPI_WALL.z0) / H) * 100}%` }}>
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
      </a>
      <Link
        href={USAGE_HREF}
        className="usage2d"
        aria-label="Quadro Usage: abrir a sala"
        style={{ ...px({ x: USAGE_WALL.x0, z: -6.4 }), width: `${((USAGE_WALL.x1 - USAGE_WALL.x0) / W) * 100}%`, height: `${(9 / H) * 100}%` }}
      >
        {!data.usage ? <small>sem leitura</small> : data.usage.rows.map((r) => (
          <span key={r.key} className="usage2d-row">
            <b>{r.label}</b>
            {r.cells.every((c) => c.empty) ? <small>a aguardar leitura</small> : r.cells.filter((c) => !c.empty).map((c) => (
              <span key={c.period}><small>{PERIOD_SHORT[c.period]}</small>{c.text}</span>
            ))}
          </span>
        ))}
        {data.usage && (
          <span className="usage2d-row">
            <b>Alura{data.usage.alura.plan && ` · ${data.usage.alura.plan}`}</b>
            <span>{data.usage.alura.credits}</span>
            {data.usage.alura.meta && <small>{data.usage.alura.meta}</small>}
          </span>
        )}
        <span className="short">Uso de cada um</span>
        <span className="go">Abrir</span>
      </Link>
      <button
        type="button"
        className="elev2d"
        style={{ ...px({ x: FLOOR.minX + 0.12, z: -0.92 }), height: `${(1.84 / H) * 100}%` }}
        onClick={() => requestElevatorRide('etsy')}
        aria-label="Elevador ao lado do escritório do Muse: subir ao Trading Floor"
        title="▲ Subir ao Trading Floor"
      >
        <b>▲</b>
        <span>Elevador</span>
      </button>
      {data.presence.map((p) => (
        <Walker key={p.agent} p={p} data={data} slot={slot} open={open} onPick={onPick} />
      ))}
      <div className="night-veil" />
    </div>
  )
}

/** As mesmas frases em lista, no telemóvel: lá as frases por cima das pessoas não cabem ou ficam fora do ecrã. */
function StatusList({ data, slot, open, onPick }: { data: OfficeData } & Picking) {
  return (
    <ul className="status2d">
      {data.presence.map((p) => (
        <li key={p.agent}>
          <button type="button" aria-expanded={open === p.agent} aria-controls={open === p.agent ? panelId : undefined} onClick={(e) => onPick(p.agent, e.currentTarget)}>
            <b>{AUTHOR_LABEL[p.agent]}</b> {bubbleText(p, data, slot)}
          </button>
        </li>
      ))}
    </ul>
  )
}
