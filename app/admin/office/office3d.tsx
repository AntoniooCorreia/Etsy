'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { AGENTS, AUTHOR_LABEL, type Agent } from '@/lib/team-shared'
import { AVATAR_COLORS } from './avatars'
import { DESKS, FLOOR, KPI_WALL, LOUNGE_SPOTS, MEETING_SEATS, ROOMS, daylight, pathBetween, targetFor, type RoomId, type Vec } from './layout-map'
import { bubbleText, fmtEur, fmtNum } from './helpers'
import type { OfficeData } from './types'

/**
 * Office em 3D (AntonioLabHQ): piso isométrico com paredes baixas, câmara com órbita e zoom suaves.
 * Leve de propósito: só formas simples, sem sombras em tempo real, sem texturas descarregadas,
 * no máximo 30 fps e só enquanto há movimento (andar, escrever, mexer a câmara). Separador escondido = parado.
 */

const WALK_SPEED = 2.2 // unidades por segundo
const WALL_H = 0.9
const WALL_T = 0.12
const FPS = 30

type Rig = {
  root: THREE.Group
  body: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  path: Vec[]
  pos: Vec
  face: Vec
  heading: number
  seated: boolean
  typing: boolean
  dest: string
  bubble: HTMLDivElement
}

/* ---------------- peças ---------------- */

const mats = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const key = color + JSON.stringify(extra)
  let m = mats.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra })
    mats.set(key, m)
  }
  return m
}

function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, extra?: Partial<THREE.MeshStandardMaterialParameters>) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, extra))
  m.position.set(x, y, z)
  return m
}

function cyl(rt: number, rb: number, h: number, color: string, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color))
  m.position.set(x, y, z)
  return m
}

function chair(x: number, z: number, faceTo: Vec, color = '#3c4a4d') {
  const g = new THREE.Group()
  g.add(box(0.55, 0.08, 0.55, color, 0, 0.45, 0))
  g.add(box(0.55, 0.55, 0.08, color, 0, 0.75, -0.26))
  g.add(cyl(0.04, 0.04, 0.42, '#2a2f31', 0, 0.21, 0, 8))
  g.add(cyl(0.25, 0.25, 0.03, '#2a2f31', 0, 0.02, 0, 12))
  g.position.set(x, 0, z)
  g.rotation.y = Math.atan2(faceTo.x - x, faceTo.z - z)
  return g
}

/** Paredes baixas à volta de cada sala, com uma abertura na porta. */
function walls(scene: THREE.Group) {
  const color = '#f7f5f0'
  const add = (x0: number, z0: number, x1: number, z1: number) => {
    const horiz = z0 === z1
    const len = horiz ? Math.abs(x1 - x0) : Math.abs(z1 - z0)
    if (len < 0.05) return
    const w = horiz ? len : WALL_T
    const d = horiz ? WALL_T : len
    scene.add(box(w, WALL_H, d, color, (x0 + x1) / 2, WALL_H / 2, (z0 + z1) / 2))
  }
  const DOOR = 1.6
  for (const r of Object.values(ROOMS)) {
    const sides: [number, number, number, number][] = [
      [r.x0, r.z0, r.x1, r.z0],
      [r.x0, r.z1, r.x1, r.z1],
      [r.x0, r.z0, r.x0, r.z1],
      [r.x1, r.z0, r.x1, r.z1],
    ]
    for (const [x0, z0, x1, z1] of sides) {
      const horiz = z0 === z1
      const hasDoor = horiz && Math.abs(z0 - r.door.z) < 0.01 && r.door.x > x0 && r.door.x < x1
      if (hasDoor) {
        add(x0, z0, r.door.x - DOOR / 2, z1)
        add(r.door.x + DOOR / 2, z0, x1, z1)
      } else add(x0, z0, x1, z1)
    }
  }
}

function plant(x: number, z: number) {
  const g = new THREE.Group()
  g.add(cyl(0.22, 0.17, 0.4, '#c9b79c', 0, 0.2, 0, 12))
  const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), mat('#5d8a5f', { flatShading: true }))
  leaves.position.y = 0.78
  g.add(leaves)
  g.position.set(x, 0, z)
  return g
}

/** Secretária com ecrã; devolve o material do ecrã para o acender quando o agente está a trabalhar. */
function desk(agent: Agent) {
  const g = new THREE.Group()
  const { seat, screen } = DESKS[agent]
  const top = agent === 'gemini' ? '#e9eef7' : agent === 'claude' ? '#d9b99b' : '#2c2f33'
  g.add(box(2.2, 0.06, 1, top, screen.x, 0.74, screen.z + 0.4))
  for (const dx of [-1, 1]) g.add(box(0.06, 0.72, 0.9, '#5b5f63', screen.x + dx * 1.02, 0.36, screen.z + 0.4))
  const screenMat = new THREE.MeshStandardMaterial({ color: '#1a1d22', emissive: '#000000', roughness: 0.4 })
  const mon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.62, 0.05), screenMat)
  mon.position.set(screen.x, 1.15, screen.z + 0.08)
  g.add(mon)
  g.add(box(1.16, 0.68, 0.03, '#2a2d31', screen.x, 1.15, screen.z + 0.04))
  g.add(cyl(0.03, 0.03, 0.36, '#2a2d31', screen.x, 0.92, screen.z + 0.04, 8))
  if (agent === 'muse') {
    // MacBook prateado aberto ao lado do ecrã
    g.add(box(0.6, 0.03, 0.42, '#c9ccd1', screen.x + 0.7, 0.79, screen.z + 0.55))
    const lid = box(0.6, 0.4, 0.02, '#c9ccd1', screen.x + 0.7, 0.98, screen.z + 0.34)
    lid.rotation.x = -0.25
    g.add(lid)
  }
  if (agent === 'claude') g.add(box(0.42, 0.03, 0.55, '#f4efe4', screen.x - 0.7, 0.79, screen.z + 0.55)) // caderno
  if (agent === 'gemini') {
    // laboratório: bancada com frascos
    for (let i = 0; i < 3; i++) g.add(cyl(0.08, 0.1, 0.28, ['#8fa3ff', '#7fd1c7', '#f2c14e'][i], screen.x + 3 + i * 0.3, 0.88, screen.z + 0.2, 10))
    g.add(box(1.6, 0.06, 0.7, '#e9eef7', screen.x + 3.3, 0.74, screen.z + 0.2))
    for (const dx of [-0.75, 0.75]) g.add(box(0.06, 0.72, 0.6, '#5b5f63', screen.x + 3.3 + dx, 0.36, screen.z + 0.2))
  }
  g.add(chair(seat.x, seat.z - 0.05, screen))
  return { group: g, screenMat }
}

/** Quadro de KPIs da loja (desenhado num canvas, sem imagens externas). */
function kpiBoard() {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const g = new THREE.Group()
  const len = KPI_WALL.z1 - KPI_WALL.z0
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, len * (360 / 640)), new THREE.MeshBasicMaterial({ map: tex }))
  panel.rotation.y = Math.PI / 2
  panel.position.set(KPI_WALL.x + 0.6, 1.55, (KPI_WALL.z0 + KPI_WALL.z1) / 2)
  g.add(panel)
  g.add(box(0.1, len * (360 / 640) + 0.12, len + 0.12, '#1f2a2c', KPI_WALL.x + 0.54, 1.55, (KPI_WALL.z0 + KPI_WALL.z1) / 2))
  g.add(box(0.1, 1.0, 0.1, '#1f2a2c', KPI_WALL.x + 0.54, 0.5, (KPI_WALL.z0 + KPI_WALL.z1) / 2))
  const draw = (k: OfficeData['kpis']) => {
    const c = canvas.getContext('2d')!
    c.fillStyle = '#16302f'
    c.fillRect(0, 0, 640, 360)
    c.fillStyle = '#e3b517'
    c.font = '700 26px system-ui, sans-serif'
    c.fillText('Loja · KPIs', 28, 46)
    const cells: [string, string][] = k
      ? [['Vendas 30d', fmtNum(k.sales30)], ['Receita 30d', fmtEur(k.revenue30)], ['Views 7d', fmtNum(k.views7)], ['Anúncios ativos', fmtNum(k.active)]]
      : [['KPIs', 'sem dados']]
    cells.forEach(([label, value], i) => {
      const x = 28 + (i % 2) * 300
      const y = 110 + Math.floor(i / 2) * 120
      c.fillStyle = '#9fbab6'
      c.font = '600 22px system-ui, sans-serif'
      c.fillText(label, x, y)
      c.fillStyle = '#ffffff'
      c.font = '800 54px system-ui, sans-serif'
      c.fillText(value, x, y + 58)
    })
    if (k?.syncedAt) {
      c.fillStyle = '#7f9c98'
      c.font = '500 18px system-ui, sans-serif'
      c.fillText(`Etsy lido ${new Date(k.syncedAt).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' })}`, 28, 340)
    }
    tex.needsUpdate = true
  }
  return { group: g, draw }
}

/** Avatar 3D com as mesmas cores e acessórios do avatar 2D. Olha para +z. */
function avatar(agent: Agent) {
  const c = AVATAR_COLORS[agent]
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const leg = (dx: number) => {
    const g = new THREE.Group()
    g.position.set(dx, 0.55, 0)
    const l = box(0.15, 0.55, 0.17, agent === 'muse' ? '#2b2f36' : agent === 'claude' ? '#4a3a33' : '#20263d', 0, -0.275, 0)
    g.add(l)
    g.add(box(0.17, 0.08, 0.26, '#1b1b1b', 0, -0.54, 0.05))
    body.add(g)
    return g
  }
  const legL = leg(-0.11)
  const legR = leg(0.11)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.36, 4, 12), mat(c.main))
  torso.position.y = 0.98
  body.add(torso)
  const arm = (dx: number) => {
    const g = new THREE.Group()
    g.position.set(dx, 1.18, 0)
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 4, 8), mat(c.main))
    a.position.y = -0.24
    g.add(a)
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(c.skin))
    hand.position.y = -0.5
    g.add(hand)
    body.add(g)
    return g
  }
  const armL = arm(-0.32)
  const armR = arm(0.32)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 20, 16), mat(c.skin))
  head.position.y = 1.52
  body.add(head)
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2.1), mat(c.hair))
  hair.position.y = 1.55
  hair.rotation.x = -0.25
  body.add(hair)
  for (const dx of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat('#1d1d1d'))
    eye.position.set(dx, 1.53, 0.19)
    body.add(eye)
  }
  if (agent === 'muse') {
    // auscultadores com fio
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 8, 24, Math.PI), mat('#0d0d0d'))
    band.position.y = 1.53
    band.rotation.z = 0
    body.add(band)
    for (const dx of [-0.23, 0.23]) body.add(box(0.07, 0.14, 0.11, '#0d0d0d', dx, 1.5, 0))
    const cable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.24, 1.44, 0), new THREE.Vector3(-0.2, 1.2, 0.2), new THREE.Vector3(-0.05, 0.95, 0.26)]), 12, 0.012, 5),
      mat('#0d0d0d'),
    )
    body.add(cable)
    // capuz da sweat
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 16, Math.PI), mat(c.accent))
    hood.position.set(0, 1.26, -0.08)
    hood.rotation.x = Math.PI / 2
    body.add(hood)
  }
  if (agent === 'claude') {
    // óculos redondos e gola clara
    for (const dx of [-0.075, 0.075]) {
      const lens = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.01, 6, 16), mat('#3b2a20'))
      lens.position.set(dx, 1.53, 0.2)
      body.add(lens)
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.04, 8, 16), mat(c.accent))
    collar.position.y = 1.3
    collar.rotation.x = Math.PI / 2
    body.add(collar)
  }
  if (agent === 'gemini') {
    // viseira clara e gola dupla
    const visor = box(0.32, 0.08, 0.06, c.accent, 0, 1.56, 0.18, { emissive: '#4b5bd6', emissiveIntensity: 0.35 })
    body.add(visor)
    for (const y of [1.28, 1.2]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 16), mat(c.accent))
      ring.position.y = y
      ring.rotation.x = Math.PI / 2
      body.add(ring)
    }
  }
  // sombra suave (disco), barata
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.38, 20), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.14, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.012
  root.add(shadow)
  return { root, body, legL, legR, armL, armR }
}

/* ---------------- cena ---------------- */

export default function Office3D({ data }: { data: OfficeData }) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ apply: (d: OfficeData) => void } | null>(null)
  const latest = useRef<OfficeData>(data)

  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const world = new THREE.Group()
    scene.add(world)

    const VIEW = 15
    const camera = new THREE.OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, 0.1, 200)
    camera.position.set(20, 22, 24)
    camera.lookAt(0, 0, 0)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minZoom = 0.8
    controls.maxZoom = 2.6
    controls.minPolarAngle = 0.45
    controls.maxPolarAngle = 1.15
    controls.zoomSpeed = 0.8
    controls.rotateSpeed = 0.6
    controls.target.set(0, 0, 0)

    // luz: céu + sol; a intensidade e as cores seguem a hora de Lisboa
    const hemi = new THREE.HemisphereLight('#ffffff', '#d8d2c4', 1.6)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight('#fff4e0', 1.6)
    sun.position.set(10, 20, 8)
    scene.add(sun)

    // chão
    const base = box(FLOOR.maxX - FLOOR.minX + 0.6, 0.3, FLOOR.maxZ - FLOOR.minZ + 0.6, '#d9d4c8', 0, -0.16, 0)
    world.add(base)
    for (const [id, r] of Object.entries(ROOMS) as [RoomId, (typeof ROOMS)[RoomId]][]) {
      const f = box(r.x1 - r.x0, 0.02, r.z1 - r.z0, r.floor, (r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2)
      f.name = `floor-${id}`
      world.add(f)
    }
    world.add(box(FLOOR.maxX - FLOOR.minX, 0.02, 2, '#cfc9bb', 0, 0, 0)) // corredor
    walls(world)

    // gabinetes
    const screens = {} as Record<Agent, THREE.MeshStandardMaterial>
    for (const a of AGENTS) {
      const d = desk(a)
      world.add(d.group)
      screens[a] = d.screenMat
    }
    // sala de reuniões: mesa grande e cadeiras
    world.add(box(3.4, 0.08, 2.2, '#8a6a4f', 0, 0.74, 4.5))
    world.add(cyl(0.12, 0.2, 0.72, '#4b3a2c', 0, 0.36, 4.5, 12))
    for (const a of AGENTS) world.add(chair(MEETING_SEATS[a].seat.x, MEETING_SEATS[a].seat.z, MEETING_SEATS[a].face, '#6f5a48'))
    world.add(chair(0, 6.4, { x: 0, z: 4.5 }, '#6f5a48')) // lugar do António
    // lounge: sofá, mesa de café, máquina
    world.add(box(4.4, 0.42, 0.9, '#6f8f8a', 8, 0.21, 6.9))
    world.add(box(4.4, 0.6, 0.25, '#5e7c78', 8, 0.6, 7.3))
    world.add(box(0.5, 0.5, 0.9, '#5e7c78', 5.6, 0.25, 6.9))
    world.add(box(0.5, 0.5, 0.9, '#5e7c78', 10.4, 0.25, 6.9))
    world.add(cyl(0.6, 0.6, 0.06, '#c8b08f', 8, 0.42, 5, 20))
    world.add(cyl(0.08, 0.08, 0.4, '#8b7d6b', 8, 0.2, 5, 8))
    world.add(box(0.7, 1.0, 0.5, '#2f3436', 11.3, 0.5, 2.0))
    world.add(box(0.5, 0.25, 0.08, '#d24c3c', 11.3, 0.8, 2.26, { emissive: '#d24c3c', emissiveIntensity: 0.4 }))
    for (const [x, z] of [[-11.2, -7.2], [3.3, -7.2], [11.2, -7.2], [-4.6, 7.3], [4.6, 1.6], [-11.2, 7.3]]) world.add(plant(x, z))

    const kpi = kpiBoard()
    world.add(kpi.group)

    // avatares
    const overlay = document.createElement('div')
    overlay.className = 'office3d-overlay'
    el.appendChild(overlay)
    const rigs = {} as Record<Agent, Rig>
    for (const a of AGENTS) {
      const parts = avatar(a)
      world.add(parts.root)
      const bubble = document.createElement('div')
      bubble.className = 'bubble3d'
      overlay.appendChild(bubble)
      rigs[a] = { ...parts, path: [], pos: { x: 0, z: 0 }, face: { x: 0, z: 1 }, heading: 0, seated: false, typing: false, dest: '', bubble }
    }

    const labels = (Object.keys(ROOMS) as RoomId[]).map((id) => {
      const r = ROOMS[id]
      const div = document.createElement('div')
      div.className = 'room3d-label'
      div.innerHTML = `<b></b><span></span>`
      div.querySelector('b')!.textContent = r.label
      div.querySelector('span')!.textContent = r.sub
      overlay.appendChild(div)
      return { div, at: new THREE.Vector3((r.x0 + r.x1) / 2, 0.05, r.z1 - 0.7) }
    })

    let first = true
    const apply = (d: OfficeData) => {
      kpi.draw(d.kpis)
      const light = daylight(new Date(d.now))
      hemi.intensity = 0.95 + 0.65 * light
      hemi.color.set(light > 0.5 ? '#ffffff' : '#c8d2ff')
      sun.intensity = 0.45 + 1.15 * light
      sun.color.set(light > 0.5 ? '#fff4e0' : '#9fb0ff')
      scene.background = new THREE.Color().lerpColors(new THREE.Color('#2a3347'), new THREE.Color('#eef1ee'), light)
      for (const p of d.presence) {
        const r = rigs[p.agent]
        const live = p.signal === 'vivo' && d.tokens[p.agent]
        const working = live && (p.state === 'a_trabalhar' || p.state === 'a_rever')
        screens[p.agent].emissive.set(working ? (p.state === 'a_rever' ? '#e3b517' : '#5fb4c2') : '#000000')
        screens[p.agent].emissiveIntensity = working ? 0.9 : 0
        const t = targetFor(p.agent, p.state)
        const key = `${t.pos.x},${t.pos.z}`
        r.bubble.textContent = `${AUTHOR_LABEL[p.agent]} · ${bubbleText(p, d)}`
        r.bubble.classList.toggle('off', !live)
        r.bubble.classList.toggle('review', live && p.state === 'a_rever')
        r.typing = working
        if (key !== r.dest) {
          r.dest = key
          r.face = t.face
          if (first) {
            r.pos = { ...t.pos }
            r.path = []
            r.seated = t.seated
          } else {
            r.path = pathBetween(r.pos, t.pos).slice(1)
            r.seated = false
          }
        }
      }
      first = false
      wake()
    }
    api.current = { apply }

    const size = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      renderer.setSize(w, h, false)
      const aspect = w / h
      const k = 0.5
      camera.left = -VIEW * aspect * k
      camera.right = VIEW * aspect * k
      camera.top = VIEW * k
      camera.bottom = -VIEW * k
      camera.updateProjectionMatrix()
      wake()
    }

    const v = new THREE.Vector3()
    const placeBubbles = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      for (const l of labels) {
        v.copy(l.at).project(camera)
        l.div.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
      }
      // balões: se dois ficarem em cima um do outro, o de trás sobe uma linha
      const placed: { x: number; y: number }[] = []
      const pts = AGENTS.map((a) => {
        const r = rigs[a]
        v.set(r.root.position.x, r.root.position.y + 2.05, r.root.position.z).project(camera)
        return { r, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
      }).sort((p, q) => q.y - p.y)
      for (const p of pts) {
        let y = p.y
        while (placed.some((o) => Math.abs(o.x - p.x) < 200 && Math.abs(o.y - y) < 26)) y -= 28
        placed.push({ x: p.x, y })
        p.r.bubble.style.transform = `translate(-50%, -100%) translate(${p.x}px, ${y}px)`
      }
    }

    let clock = performance.now()
    let raf = 0
    let last = 0
    let controlsMoving = false
    controls.addEventListener('start', () => { controlsMoving = true; wake() })
    controls.addEventListener('end', () => { controlsMoving = false })
    controls.addEventListener('change', () => wake())

    const step = (dt: number, t: number) => {
      let busy = false
      for (const a of AGENTS) {
        const r = rigs[a]
        if (r.path.length) {
          busy = true
          const next = r.path[0]
          const dx = next.x - r.pos.x
          const dz = next.z - r.pos.z
          const dist = Math.hypot(dx, dz)
          const move = WALK_SPEED * dt
          if (dist <= move) {
            r.pos = { ...next }
            r.path.shift()
            if (!r.path.length) r.seated = true
          } else {
            r.pos = { x: r.pos.x + (dx / dist) * move, z: r.pos.z + (dz / dist) * move }
          }
          r.heading = Math.atan2(dx, dz)
          const swing = Math.sin(t * 9) * 0.6
          r.legL.rotation.x = swing
          r.legR.rotation.x = -swing
          r.armL.rotation.x = -swing * 0.6
          r.armR.rotation.x = swing * 0.6
          r.body.position.y = Math.abs(Math.sin(t * 9)) * 0.04
        } else {
          // chegou: vira-se para a secretária / mesa e senta-se
          r.heading = Math.atan2(r.face.x - r.pos.x, r.face.z - r.pos.z)
          r.legL.rotation.x = r.legR.rotation.x = r.seated ? -Math.PI / 2 : 0
          r.body.position.y = r.seated ? -0.08 : 0
          if (r.typing && r.seated) {
            busy = true
            r.armL.rotation.x = -1.15 + Math.sin(t * 14) * 0.08
            r.armR.rotation.x = -1.15 + Math.sin(t * 14 + 1.7) * 0.08
          } else {
            r.armL.rotation.x = r.armR.rotation.x = r.seated ? -0.35 : 0
          }
        }
        // sentado, o corpo recua um pouco para cima da cadeira
        const back = r.seated && !r.path.length ? 0.18 : 0
        r.root.position.set(r.pos.x - Math.sin(r.heading) * back, 0, r.pos.z - Math.cos(r.heading) * back)
        r.root.rotation.y = r.heading
      }
      return busy
    }

    let sleeping = true
    function wake() {
      if (sleeping) {
        sleeping = false
        clock = performance.now()
        raf = requestAnimationFrame(loop)
      }
    }
    function loop(now: number) {
      if (document.visibilityState !== 'visible') {
        sleeping = true
        return
      }
      if (now - last < 1000 / FPS) {
        raf = requestAnimationFrame(loop)
        return
      }
      const dt = Math.min(0.1, (now - clock) / 1000)
      clock = now
      last = now
      const busy = step(dt, now / 1000)
      const moving = controls.update() || controlsMoving
      renderer.render(scene, camera)
      placeBubbles()
      if (busy || moving) raf = requestAnimationFrame(loop)
      else sleeping = true
    }

    const ro = new ResizeObserver(size)
    ro.observe(el)
    const onVis = () => document.visibilityState === 'visible' && wake()
    document.addEventListener('visibilitychange', onVis)

    size()
    apply(latest.current)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material as THREE.Material & { map?: THREE.Texture | null }
          m.map?.dispose()
          if (![...mats.values()].includes(m as THREE.MeshStandardMaterial)) m.dispose()
        }
      })
      for (const m of mats.values()) m.dispose()
      mats.clear()
      renderer.dispose()
      el.innerHTML = ''
      api.current = null
    }
  }, [])

  // dados novos (atualização a cada 20 s): os avatares andam até ao sítio do estado real
  useEffect(() => {
    latest.current = data
    api.current?.apply(data)
  }, [data])

  return <div ref={host} className="office3d" aria-label="Escritório em 3D: arrasta para rodar, roda do rato para zoom" />
}
