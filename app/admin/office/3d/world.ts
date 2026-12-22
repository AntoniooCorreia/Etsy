import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { AGENTS, type Agent } from '@/lib/team-shared'
import { PERIOD_SHORT } from '@/lib/usage-shared'
import { CORRIDOR_END, DESKS, FLOOR, KPI_WALL, ROOMS, USAGE_WALL, type RoomId, type Vec } from '../layout-map'
import { fmtEur, fmtNum } from '../helpers'
import type { OfficeData } from '../types'
import { carpet, concrete, fabric, plaster, screenUI, tiles, woodFloor, woodPanel } from './textures'
import { placeFor } from './places'

/**
 * Edifício e mobiliário do Office. Tudo o que não mexe é juntado no fim num punhado de malhas
 * (uma por material), para a placa gráfica desenhar pouco. O que mexe (cadeiras dos agentes,
 * ecrãs, quadro de KPIs, televisão da sala de reuniões) fica à parte.
 */

const WALL_H = 1.05
const WALL_T = 0.12

type Mats = ReturnType<typeof makeMaterials>

function makeMaterials() {
  const tex: THREE.Texture[] = []
  const keep = <T extends { map: THREE.Texture; normal: THREE.Texture }>(t: T) => {
    tex.push(t.map, t.normal)
    return t
  }
  const oak = keep(woodFloor('#c69c6d'))
  const walnut = keep(woodFloor('#7b5a3f'))
  const carp = keep(carpet('#56646a'))
  const terr = keep(tiles('#e9e2d6'))
  const labT = keep(tiles('#dfe4ec'))
  const conc = keep(concrete('#cbc6bd'))
  const plas = keep(plaster('#f2eee7'))
  const fabTeal = keep(fabric('#5d7f79'))
  const fabGrey = keep(fabric('#3d4446'))
  const fabWarm = keep(fabric('#7a6352'))
  const panel = keep(woodPanel('#8c6648'))
  const panelLight = keep(woodPanel('#cfae86'))
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...p })
  return {
    tex,
    floor: {
      muse: std({ map: walnut.map, normalMap: walnut.normal, roughness: 0.55 }),
      claude: std({ map: oak.map, normalMap: oak.normal, roughness: 0.6 }),
      gemini: std({ map: labT.map, normalMap: labT.normal, roughness: 0.35 }),
      atrio: std({ map: conc.map, normalMap: conc.normal, roughness: 0.45 }),
      reunioes: std({ map: carp.map, normalMap: carp.normal, roughness: 0.95 }),
      lounge: std({ map: terr.map, normalMap: terr.normal, roughness: 0.4 }),
      usage: std({ map: labT.map, normalMap: labT.normal, roughness: 0.4, color: '#e6e7f2' }),
      corridor: std({ map: conc.map, normalMap: conc.normal, roughness: 0.5, color: '#e9e6e0' }),
    } as Record<RoomId | 'corridor', THREE.MeshStandardMaterial>,
    wall: std({ map: plas.map, normalMap: plas.normal, roughness: 0.92 }),
    trim: std({ color: '#e2dacd', roughness: 0.55 }),
    base: std({ color: '#d8d2c7', roughness: 0.7 }),
    slab: std({ color: '#cfc9bd', roughness: 0.9 }),
    walnut: std({ map: panel.map, normalMap: panel.normal, roughness: 0.45 }),
    oakDesk: std({ map: panelLight.map, normalMap: panelLight.normal, roughness: 0.5 }),
    meetingTop: new THREE.MeshPhysicalMaterial({ map: panel.map, normalMap: panel.normal, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    whiteTop: std({ color: '#eef0f3', roughness: 0.35 }),
    metal: std({ color: '#2b2e31', roughness: 0.35, metalness: 0.8 }),
    steel: std({ color: '#b9bec4', roughness: 0.25, metalness: 0.9 }),
    blackPlastic: std({ color: '#1b1d20', roughness: 0.45 }),
    darkPlastic: std({ color: '#2a2d31', roughness: 0.5 }),
    keycaps: std({ color: '#d9d9d6', roughness: 0.6 }),
    ceramic: std({ color: '#f5f3ee', roughness: 0.25 }),
    terracotta: std({ color: '#b86f4b', roughness: 0.8 }),
    soil: std({ color: '#3b2b20', roughness: 1 }),
    leaf: std({ color: '#4f7f4f', roughness: 0.6, side: THREE.DoubleSide }),
    leafDark: std({ color: '#3e6b44', roughness: 0.6, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#dfeef0', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.22, envMapIntensity: 1.2, depthWrite: false }),
    flask: new THREE.MeshPhysicalMaterial({ color: '#e9f3ff', roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false }),
    liquidA: std({ color: '#8fa3ff', roughness: 0.2, emissive: '#2e3d9e', emissiveIntensity: 0.3 }),
    liquidB: std({ color: '#7fd1c7', roughness: 0.2, emissive: '#1f6b63', emissiveIntensity: 0.3 }),
    liquidC: std({ color: '#f2c14e', roughness: 0.2, emissive: '#8a5f00', emissiveIntensity: 0.3 }),
    sofa: std({ map: fabTeal.map, normalMap: fabTeal.normal, roughness: 0.95 }),
    chairFab: std({ map: fabGrey.map, normalMap: fabGrey.normal, roughness: 0.95 }),
    chairWarm: std({ map: fabWarm.map, normalMap: fabWarm.normal, roughness: 0.95 }),
    rug: std({ map: carp.map, normalMap: carp.normal, color: '#d8c8b0', roughness: 1 }),
    books: std({ vertexColors: true, roughness: 0.75 }),
    paper: std({ color: '#f7f4ec', roughness: 0.9 }),
    lampShade: std({ color: '#f2efe8', roughness: 0.6, emissive: '#ffd9a0', emissiveIntensity: 0 }),
    bulb: new THREE.MeshBasicMaterial({ color: '#fff1d6' }),
    redLed: std({ color: '#d24c3c', emissive: '#d24c3c', emissiveIntensity: 0.8 }),
    whiteboard: std({ color: '#fbfbf9', roughness: 0.2 }),
    aluminium: std({ color: '#c9ccd1', roughness: 0.3, metalness: 0.85 }),
  }
}

/* ---------------- primitivas ---------------- */

const box = (g: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, r = 0) => {
  const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}
const cyl = (g: THREE.Object3D, rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 20) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}
const faceAngle = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z)

/** Cadeira de escritório: base de 5 pés com rodízios, coluna, assento e costas estofados, braços. */
export function officeChair(mats: Mats, fab: THREE.Material) {
  const g = new THREE.Group()
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = box(g, 0.05, 0.035, 0.3, mats.metal, Math.sin(a) * 0.15, 0.07, Math.cos(a) * 0.15)
    leg.rotation.y = a
    cyl(g, 0.028, 0.028, 0.035, mats.blackPlastic, Math.sin(a) * 0.29, 0.03, Math.cos(a) * 0.29, 10).rotation.z = Math.PI / 2
  }
  cyl(g, 0.03, 0.03, 0.32, mats.steel, 0, 0.25, 0, 12)
  box(g, 0.5, 0.09, 0.48, fab, 0, 0.45, 0, 0.04)
  const back = box(g, 0.46, 0.5, 0.07, fab, 0, 0.8, -0.24, 0.04)
  back.rotation.x = -0.12
  box(g, 0.06, 0.32, 0.04, mats.metal, 0, 0.55, -0.24)
  for (const s of [-1, 1]) {
    box(g, 0.04, 0.2, 0.04, mats.metal, s * 0.26, 0.58, 0.02)
    box(g, 0.06, 0.03, 0.26, mats.blackPlastic, s * 0.26, 0.69, 0.04, 0.012)
  }
  return g
}

/** Cadeira de reuniões em madeira e tecido. */
function meetingChair(mats: Mats) {
  const g = new THREE.Group()
  for (const [x, z] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]]) cyl(g, 0.022, 0.018, 0.44, mats.walnut, x, 0.22, z, 8)
  box(g, 0.48, 0.07, 0.46, mats.chairWarm, 0, 0.47, 0, 0.03)
  const back = box(g, 0.46, 0.34, 0.05, mats.walnut, 0, 0.78, -0.22, 0.02)
  back.rotation.x = -0.1
  return g
}

function plant(g: THREE.Group, mats: Mats, x: number, z: number, scale = 1, seed = 1) {
  const p = new THREE.Group()
  const pot = new THREE.Mesh(
    new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.16, 0), new THREE.Vector2(0.2, 0.36), new THREE.Vector2(0.21, 0.38), new THREE.Vector2(0.19, 0.38), new THREE.Vector2(0.18, 0.33)], 20),
    mats.terracotta,
  )
  pot.castShadow = pot.receiveShadow = true
  p.add(pot)
  cyl(p, 0.18, 0.18, 0.02, mats.soil, 0, 0.33, 0, 16)
  let s = seed * 9301
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
  // folhas: elipsoides finos que saem do vaso em leque, com inclinações diferentes
  const leafGeo = new THREE.SphereGeometry(1, 10, 6)
  for (let i = 0; i < 22; i++) {
    const pivot = new THREE.Group()
    pivot.position.y = 0.34
    pivot.rotation.y = r() * Math.PI * 2
    const bend = new THREE.Group()
    bend.rotation.x = 0.15 + r() * 0.95
    pivot.add(bend)
    const len = 0.32 + r() * 0.3
    const leaf = new THREE.Mesh(leafGeo, i % 3 ? mats.leaf : mats.leafDark)
    leaf.scale.set(0.055 + r() * 0.03, len / 2, 0.012)
    leaf.position.y = len / 2
    leaf.castShadow = true
    bend.add(leaf)
    p.add(pivot)
  }
  p.position.set(x, 0, z)
  p.scale.setScalar(scale)
  g.add(p)
}

function lamp(g: THREE.Group, mats: Mats, x: number, z: number, y = 2.15) {
  cyl(g, 0.006, 0.006, 3 - y, mats.metal, x, y + (3 - y) / 2, z, 6)
  const shade = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.03, 0.18), new THREE.Vector2(0.12, 0.12), new THREE.Vector2(0.26, 0.0)], 28), mats.lampShade)
  shade.position.set(x, y - 0.18, z)
  g.add(shade)
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), mats.bulb)
  b.position.set(x, y - 0.16, z)
  g.add(b)
}

function bookshelf(g: THREE.Group, mats: Mats, x: number, z: number, rot: number, seed: number) {
  const s = new THREE.Group()
  for (const dx of [-0.6, 0.6]) box(s, 0.04, 1.6, 0.32, mats.walnut, dx, 0.8, 0)
  for (let k = 0; k < 5; k++) box(s, 1.24, 0.03, 0.32, mats.walnut, 0, 0.02 + k * 0.38, 0)
  const colors = ['#8c3b2e', '#c9a227', '#2f5d62', '#e8e2d0', '#3c3f58', '#6d8a4a', '#b5653a', '#1f2a36']
  let q = seed * 7
  const r = () => ((q = (q * 16807) % 2147483647) / 2147483647)
  const geos: THREE.BufferGeometry[] = []
  for (let k = 0; k < 4; k++) {
    let bx = -0.56
    while (bx < 0.52) {
      const w = 0.03 + r() * 0.04
      const h = 0.22 + r() * 0.1
      const geo = new THREE.BoxGeometry(w, h, 0.22).toNonIndexed()
      const col = new THREE.Color(colors[Math.floor(r() * colors.length)])
      const arr = new Float32Array(geo.attributes.position.count * 3)
      for (let i = 0; i < geo.attributes.position.count; i++) col.toArray(arr, i * 3)
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
      geo.translate(bx + w / 2, 0.035 + k * 0.38 + h / 2, 0.02)
      if (r() < 0.12) geo.rotateZ(0.05)
      geos.push(geo)
      bx += w + 0.004
      if (r() < 0.1) bx += 0.08
    }
  }
  const books = new THREE.Mesh(mergeGeometries(geos), mats.books)
  books.castShadow = books.receiveShadow = true
  s.add(books)
  s.position.set(x, 0, z)
  s.rotation.y = rot
  g.add(s)
}

/* ---------------- divisões ---------------- */

function floors(g: THREE.Group, mats: Mats) {
  const slab = new THREE.Mesh(new RoundedBoxGeometry(FLOOR.maxX - FLOOR.minX + 0.8, 0.36, FLOOR.maxZ - FLOOR.minZ + 0.8, 2, 0.06), mats.slab)
  slab.position.set((FLOOR.minX + FLOOR.maxX) / 2, -0.185, 0)
  slab.receiveShadow = true
  g.add(slab)
  const plank = 1.45 // metros por repetição da textura
  const addFloor = (mat: THREE.MeshStandardMaterial, x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0
    const d = z1 - z0
    const geo = new THREE.PlaneGeometry(w, d)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / plank), uv.getY(i) * (d / plank))
    const m = new THREE.Mesh(geo, mat)
    m.rotation.x = -Math.PI / 2
    m.position.set((x0 + x1) / 2, 0.001, (z0 + z1) / 2)
    m.receiveShadow = true
    g.add(m)
  }
  for (const [id, r] of Object.entries(ROOMS) as [RoomId, (typeof ROOMS)[RoomId]][]) addFloor(mats.floor[id], r.x0, r.x1, r.z0, r.z1)
  addFloor(mats.floor.corridor, FLOOR.minX, CORRIDOR_END, -1, 1)
}

function walls(g: THREE.Group, mats: Mats) {
  const DOOR = 1.6
  const seg = (x0: number, z0: number, x1: number, z1: number, glass: boolean) => {
    const horiz = Math.abs(z0 - z1) < 1e-6
    const len = horiz ? Math.abs(x1 - x0) : Math.abs(z1 - z0)
    if (len < 0.05) return
    const w = horiz ? len : WALL_T
    const d = horiz ? WALL_T : len
    const cx = (x0 + x1) / 2
    const cz = (z0 + z1) / 2
    if (glass) {
      // divisória de vidro com caixilho
      box(g, horiz ? w : 0.06, 0.05, horiz ? 0.06 : d, mats.aluminium, cx, 0.025, cz)
      box(g, horiz ? w : 0.02, WALL_H - 0.08, horiz ? 0.02 : d, mats.glass, cx, WALL_H / 2, cz).castShadow = false
      box(g, horiz ? w : 0.05, 0.03, horiz ? 0.05 : d, mats.aluminium, cx, WALL_H - 0.015, cz)
      return
    }
    box(g, w, WALL_H, d, mats.wall, cx, WALL_H / 2, cz)
    box(g, w + (horiz ? 0 : 0.02), 0.035, d + (horiz ? 0.02 : 0), mats.trim, cx, WALL_H + 0.0175, cz)
    box(g, w + (horiz ? 0 : 0.03), 0.09, d + (horiz ? 0.03 : 0), mats.base, cx, 0.045, cz)
  }
  const done = new Set<string>()
  for (const [id, r] of Object.entries(ROOMS) as [RoomId, (typeof ROOMS)[RoomId]][]) {
    const sides: [number, number, number, number][] = [
      [r.x0, r.z0, r.x1, r.z0],
      [r.x0, r.z1, r.x1, r.z1],
      [r.x0, r.z0, r.x0, r.z1],
      [r.x1, r.z0, r.x1, r.z1],
    ]
    for (const [x0, z0, x1, z1] of sides) {
      const key = [x0, z0, x1, z1].join(',')
      if (done.has(key)) continue
      done.add(key)
      const horiz = z0 === z1
      // o lado do corredor já tem as paredes do laboratório e do lounge; entre elas fica a entrada
      if (id === 'usage' && !horiz && x0 === r.x0) continue
      const glass = id === 'reunioes' && horiz && Math.abs(z0 - 1) < 1e-6
      const hasDoor = horiz && Math.abs(z0 - r.door.z) < 0.01 && r.door.x > x0 && r.door.x < x1
      if (hasDoor) {
        seg(x0, z0, r.door.x - DOOR / 2, z1, glass)
        seg(r.door.x + DOOR / 2, z0, x1, z1, glass)
        // ombreiras da porta
        for (const s of [-1, 1]) box(g, 0.06, WALL_H + 0.02, WALL_T + 0.04, mats.trim, r.door.x + (s * DOOR) / 2, (WALL_H + 0.02) / 2, z0)
      } else seg(x0, z0, x1, z1, glass)
    }
  }
}

function desk(g: THREE.Group, mats: Mats, agent: Agent) {
  const { screen } = DESKS[agent]
  const x = screen.x
  const z = screen.z + 0.4
  const top = agent === 'muse' ? mats.walnut : agent === 'claude' ? mats.oakDesk : mats.whiteTop
  box(g, 2.2, 0.045, 1.0, top, x, 0.75, z, 0.015)
  // pés em L metálicos e barra de cabos
  for (const s of [-1, 1]) {
    box(g, 0.05, 0.72, 0.05, mats.metal, x + s * 1.02, 0.36, z - 0.42)
    box(g, 0.05, 0.72, 0.05, mats.metal, x + s * 1.02, 0.36, z + 0.42)
    box(g, 0.05, 0.05, 0.9, mats.metal, x + s * 1.02, 0.7, z)
  }
  box(g, 1.9, 0.08, 0.12, mats.metal, x, 0.62, z - 0.38)
  // teclado e rato
  box(g, 0.44, 0.02, 0.14, mats.darkPlastic, x, 0.783, z + 0.3, 0.008)
  box(g, 0.42, 0.006, 0.12, mats.keycaps, x, 0.795, z + 0.3)
  box(g, 0.06, 0.025, 0.1, mats.darkPlastic, x + 0.36, 0.785, z + 0.3, 0.012)
  // caneca
  cyl(g, 0.04, 0.036, 0.1, mats.ceramic, x - 0.75, 0.82, z + 0.15, 16)
  // candeeiro de secretária
  cyl(g, 0.07, 0.08, 0.02, mats.metal, x - 0.9, 0.783, z - 0.3, 16)
  const arm = box(g, 0.02, 0.45, 0.02, mats.metal, x - 0.9, 1.0, z - 0.25)
  arm.rotation.x = 0.35
  const head = cyl(g, 0.04, 0.07, 0.1, mats.metal, x - 0.9, 1.2, z - 0.12, 14)
  head.rotation.x = 0.9
  if (agent === 'muse') {
    // MacBook prateado aberto, papéis de revisão
    box(g, 0.32, 0.012, 0.22, mats.aluminium, x + 0.65, 0.78, z + 0.2, 0.005)
    const lid = box(g, 0.32, 0.22, 0.008, mats.aluminium, x + 0.65, 0.89, z + 0.09, 0.004)
    lid.rotation.x = -0.25
    for (let i = 0; i < 3; i++) {
      const p = box(g, 0.21, 0.002, 0.3, mats.paper, x - 0.45 + i * 0.03, 0.775 + i * 0.002, z + 0.2, 0)
      p.rotation.y = -0.15 + i * 0.12
    }
  }
  if (agent === 'claude') {
    // caderno aberto e mesa digitalizadora
    box(g, 0.42, 0.012, 0.28, mats.paper, x - 0.45, 0.78, z + 0.25)
    box(g, 0.34, 0.01, 0.24, mats.blackPlastic, x + 0.65, 0.778, z + 0.2, 0.01)
    bookshelf(g, mats, x + 3.2, -7.65, 0, 5)
  }
  if (agent === 'gemini') {
    // bancada de laboratório com frascos e quadro branco
    const bx = x + 3.3
    box(g, 1.6, 0.05, 0.7, mats.whiteTop, bx, 0.9, z - 0.2, 0.01)
    for (const s of [-1, 1]) for (const dz of [-0.28, 0.28]) box(g, 0.04, 0.88, 0.04, mats.metal, bx + s * 0.75, 0.44, z - 0.2 + dz)
    const liquids = [mats.liquidA, mats.liquidB, mats.liquidC]
    for (let i = 0; i < 3; i++) {
      const fx = bx - 0.45 + i * 0.35
      const flask = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.0, 0), new THREE.Vector2(0.1, 0.0), new THREE.Vector2(0.11, 0.04), new THREE.Vector2(0.06, 0.18), new THREE.Vector2(0.03, 0.24), new THREE.Vector2(0.03, 0.3)], 20), mats.flask)
      flask.position.set(fx, 0.925, z - 0.2)
      g.add(flask)
      const liq = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.0, 0), new THREE.Vector2(0.095, 0.0), new THREE.Vector2(0.1, 0.04), new THREE.Vector2(0.075, 0.1), new THREE.Vector2(0.0, 0.1)], 20), liquids[i])
      liq.position.set(fx, 0.93, z - 0.2)
      g.add(liq)
    }
    box(g, 2.0, 1.0, 0.04, mats.whiteboard, x + 0.2, 1.6, -7.9)
    box(g, 2.06, 1.06, 0.03, mats.aluminium, x + 0.2, 1.6, -7.93)
  }
  // monitor: braço, moldura fina e ecrã (material à parte, para acender)
  cyl(g, 0.09, 0.1, 0.015, mats.metal, x, 0.78, z - 0.35, 16)
  box(g, 0.04, 0.38, 0.03, mats.metal, x, 0.97, z - 0.36)
  box(g, 1.02, 0.6, 0.035, mats.blackPlastic, x, 1.2, z - 0.32, 0.01)
}

function meetingRoom(g: THREE.Group, mats: Mats) {
  box(g, 3.4, 0.06, 2.2, mats.meetingTop, 0, 0.75, 4.5, 0.03)
  for (const dx of [-1.0, 1.0]) {
    box(g, 0.1, 0.7, 1.2, mats.metal, dx, 0.37, 4.5)
    box(g, 0.5, 0.03, 1.5, mats.metal, dx, 0.015, 4.5)
  }
  // móvel do ecrã, encostado à parede do lado do átrio (o ecrã está em meetingTV)
  box(g, 0.4, 0.5, 2.4, mats.walnut, -3.74, 0.25, 4.5, 0.02)
  lamp(g, mats, -0.8, 4.5, 2.0)
  lamp(g, mats, 0.8, 4.5, 2.0)
  plant(g, mats, -3.4, 7.4, 1.1, 3)
  plant(g, mats, 3.4, 7.4, 1.0, 4)
}

function lounge(g: THREE.Group, mats: Mats) {
  // sofá de três lugares com almofadas
  const sx = 8
  const sz = 6.9
  box(g, 4.4, 0.24, 0.95, mats.sofa, sx, 0.2, sz, 0.06)
  for (let i = -1; i <= 1; i++) {
    box(g, 1.36, 0.16, 0.8, mats.sofa, sx + i * 1.4, 0.4, sz - 0.04, 0.07)
    const back = box(g, 1.36, 0.5, 0.24, mats.sofa, sx + i * 1.4, 0.7, sz + 0.34, 0.09)
    back.rotation.x = -0.12
  }
  for (const s of [-1, 1]) box(g, 0.24, 0.62, 0.95, mats.sofa, sx + s * 2.28, 0.33, sz, 0.08)
  for (const [x, z] of [[-2.2, -0.4], [2.2, -0.4], [-2.2, 0.4], [2.2, 0.4]]) cyl(g, 0.025, 0.02, 0.08, mats.walnut, sx + x, 0.04, sz + z, 8)
  // tapete e mesa de café redonda
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), mats.rug)
  rug.rotation.x = -Math.PI / 2
  rug.position.set(8, 0.006, 5.2)
  rug.receiveShadow = true
  g.add(rug)
  cyl(g, 0.45, 0.45, 0.04, mats.walnut, 8, 0.42, 5.2, 36)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2
    const leg = cyl(g, 0.018, 0.018, 0.44, mats.metal, 8 + Math.sin(a) * 0.3, 0.2, 5.2 + Math.cos(a) * 0.3, 8)
    leg.rotation.set(Math.cos(a) * 0.15, 0, -Math.sin(a) * 0.15)
  }
  cyl(g, 0.04, 0.036, 0.1, mats.ceramic, 7.85, 0.49, 5.1, 16)
  // bancada de café com máquina
  box(g, 1.8, 0.9, 0.6, mats.walnut, 11.0, 0.45, 2.2, 0.02)
  box(g, 1.84, 0.04, 0.64, mats.whiteTop, 11.0, 0.92, 2.2)
  box(g, 0.42, 0.5, 0.38, mats.steel, 11.2, 1.19, 2.15, 0.04)
  box(g, 0.3, 0.1, 0.02, mats.blackPlastic, 11.2, 1.3, 2.35)
  box(g, 0.06, 0.03, 0.02, mats.redLed, 11.3, 1.3, 2.365)
  box(g, 0.3, 0.02, 0.2, mats.metal, 11.2, 0.95, 2.3)
  for (let i = 0; i < 3; i++) cyl(g, 0.04, 0.036, 0.1, mats.ceramic, 10.4 + i * 0.12, 0.99, 2.2, 14)
  lamp(g, mats, 8, 5.2, 2.05)
  plant(g, mats, 11.4, 7.4, 1.25, 7)
  plant(g, mats, 4.6, 1.6, 0.9, 8)
}

function atrio(g: THREE.Group, mats: Mats) {
  // banco de espera e plantas
  box(g, 1.8, 0.1, 0.5, mats.walnut, -7, 0.45, 7.5, 0.02)
  for (const dx of [-0.75, 0.75]) box(g, 0.06, 0.4, 0.42, mats.metal, -7 + dx, 0.2, 7.5)
  plant(g, mats, -11.3, 7.4, 1.3, 11)
  plant(g, mats, -4.6, 7.4, 1.0, 12)
}

function officeDecor(g: THREE.Group, mats: Mats) {
  plant(g, mats, -11.3, -7.3, 1.2, 21)
  plant(g, mats, -4.7, -7.3, 0.9, 22)
  plant(g, mats, 3.3, -2.0, 0.9, 23)
  plant(g, mats, 11.4, -2.0, 1.1, 24)
  bookshelf(g, mats, -10.6, -7.65, 0, 25)
  // sofá pequeno no gabinete do Muse (gestão)
  box(g, 1.4, 0.4, 0.7, mats.chairFab, -10.6, 0.2, -2.0, 0.06)
  box(g, 1.4, 0.4, 0.18, mats.chairFab, -10.6, 0.55, -1.72, 0.06)
  for (const [x, z] of [[-8, -4.5], [0, -4.5], [8, -4.5]]) lamp(g, mats, x, z, 2.1)
}

/** Sala Usage: mesa alta com bancos virados para o quadro, armário de servidores e plantas. */
function usageRoom(g: THREE.Group, mats: Mats) {
  cyl(g, 0.7, 0.7, 0.05, mats.whiteTop, 14.5, 1.0, -3.2, 36)
  cyl(g, 0.05, 0.05, 0.98, mats.metal, 14.5, 0.5, -3.2, 16)
  cyl(g, 0.4, 0.42, 0.03, mats.metal, 14.5, 0.015, -3.2, 32)
  for (const dx of [-0.95, 0.95]) {
    cyl(g, 0.2, 0.2, 0.07, mats.chairFab, 14.5 + dx, 0.7, -2.9, 24)
    cyl(g, 0.03, 0.03, 0.66, mats.steel, 14.5 + dx, 0.35, -2.9, 12)
    cyl(g, 0.2, 0.22, 0.03, mats.metal, 14.5 + dx, 0.015, -2.9, 24)
  }
  for (const z of [3.2, 4.2]) {
    box(g, 0.8, 1.7, 0.85, mats.blackPlastic, 12.55, 0.85, z, 0.02)
    for (let i = 0; i < 6; i++) box(g, 0.02, 0.16, 0.7, mats.darkPlastic, 12.96, 0.3 + i * 0.23, z)
  }
  box(g, 0.5, 0.42, 2.0, mats.walnut, 16.5, 0.21, 4.2, 0.03)
  lamp(g, mats, 14.5, -3.2, 2.2)
  plant(g, mats, 16.4, 7.3, 1.2, 31)
  plant(g, mats, 12.7, 7.3, 1.0, 32)
}

/* ---------------- quadros dinâmicos ---------------- */

function canvasPanel(w: number, h: number, px: number) {
  const canvas = document.createElement('canvas')
  canvas.width = px
  canvas.height = Math.round((px * h) / w)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))
  mesh.userData.board = true
  return { canvas, tex, mesh }
}

function kpiBoard(g: THREE.Group, mats: Mats) {
  const len = KPI_WALL.z1 - KPI_WALL.z0
  const h = len * (360 / 640)
  const p = canvasPanel(len, h, 768)
  p.mesh.rotation.y = Math.PI / 2
  p.mesh.position.set(KPI_WALL.x + 0.6, 1.55, (KPI_WALL.z0 + KPI_WALL.z1) / 2)
  g.add(p.mesh)
  box(g, 0.08, h + 0.1, len + 0.1, mats.blackPlastic, KPI_WALL.x + 0.55, 1.55, (KPI_WALL.z0 + KPI_WALL.z1) / 2, 0.02)
  box(g, 0.08, 1.0, 0.08, mats.metal, KPI_WALL.x + 0.55, 0.5, (KPI_WALL.z0 + KPI_WALL.z1) / 2)
  box(g, 0.5, 0.03, 0.4, mats.metal, KPI_WALL.x + 0.55, 0.015, (KPI_WALL.z0 + KPI_WALL.z1) / 2)
  const W = p.canvas.width
  const H = p.canvas.height
  const draw = (k: OfficeData['kpis']) => {
    const c = p.canvas.getContext('2d')!
    const grad = c.createLinearGradient(0, 0, 0, H)
    grad.addColorStop(0, '#173533')
    grad.addColorStop(1, '#0f2423')
    c.fillStyle = grad
    c.fillRect(0, 0, W, H)
    const u = W / 640
    c.fillStyle = '#e3b517'
    c.font = `700 ${26 * u}px system-ui, sans-serif`
    c.fillText('Loja · KPIs', 28 * u, 46 * u)
    const cells: [string, string][] = k
      ? [['Vendas 30d', fmtNum(k.sales30)], ['Receita 30d', fmtEur(k.revenue30)], ['Views 7d', fmtNum(k.views7)], ['Anúncios ativos', fmtNum(k.active)]]
      : [['KPIs', 'sem dados']]
    cells.forEach(([label, value], i) => {
      const x = (28 + (i % 2) * 300) * u
      const y = (110 + Math.floor(i / 2) * 120) * u
      c.fillStyle = '#9fbab6'
      c.font = `600 ${22 * u}px system-ui, sans-serif`
      c.fillText(label, x, y)
      c.fillStyle = '#ffffff'
      c.font = `800 ${54 * u}px system-ui, sans-serif`
      c.fillText(value, x, y + 58 * u)
    })
    if (k?.syncedAt) {
      c.fillStyle = '#7f9c98'
      c.font = `500 ${18 * u}px system-ui, sans-serif`
      c.fillText(`Etsy lido ${new Date(k.syncedAt).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' })}`, 28 * u, 340 * u)
    }
    p.tex.needsUpdate = true
  }
  return draw
}

/** Quadro da sala Usage: os mesmos textos do cartão (o que não tem registo diz "sem registo"). */
function usageBoard3d(g: THREE.Group, mats: Mats) {
  const len = USAGE_WALL.x1 - USAGE_WALL.x0
  const h = 2.5
  const cx = (USAGE_WALL.x0 + USAGE_WALL.x1) / 2
  const p = canvasPanel(len, h, 1024)
  p.mesh.position.set(cx, 1.55, USAGE_WALL.z + 0.2)
  g.add(p.mesh)
  box(g, len + 0.1, h + 0.1, 0.08, mats.blackPlastic, cx, 1.55, USAGE_WALL.z + 0.14, 0.02)
  const W = p.canvas.width
  const H = p.canvas.height
  const draw = (b: OfficeData['usage']) => {
    const c = p.canvas.getContext('2d')!
    const text = (s: string, x: number, y: number, size: number, color: string, weight = 700, max = W) => {
      c.fillStyle = color
      c.font = `${weight} ${size}px system-ui, sans-serif`
      c.fillText(s, x, y, max)
    }
    c.fillStyle = '#1f2440'
    c.fillRect(0, 0, W, H)
    text('Usage', 40, 70, 48, '#ffffff', 800)
    if (!b) text('não consegui ler os registos', 40, 170, 40, '#b9c0e6')
    b?.rows.forEach((r, i) => {
      const y = 145 + i * 122
      text(r.label, 40, y, 32, '#e3b517')
      r.cells.forEach((cell, k) => {
        const x = 40 + k * 322
        text(`${PERIOD_SHORT[cell.period]}${cell.stale ? ' · desatualizado' : ''}`, x, y + 34, 22, '#b9c0e6', 600, 300)
        text(cell.text, x, y + 72, 34, cell.empty || cell.stale ? '#b9c0e6' : '#ffffff', 700, 300)
      })
    })
    p.tex.needsUpdate = true
  }
  return { draw, mesh: p.mesh }
}

/** Televisão da sala de reuniões: mostra o horário das reuniões (06:30 e 20:30). É só o horário: não mexe nos avatares. */
function meetingTV(g: THREE.Group, mats: Mats) {
  const p = canvasPanel(2.0, 1.12, 640)
  p.mesh.rotation.y = Math.PI / 2
  p.mesh.position.set(-3.66, 1.25, 4.5)
  g.add(p.mesh)
  box(g, 0.05, 1.2, 2.08, mats.blackPlastic, -3.69, 1.25, 4.5, 0.015)
  const W = p.canvas.width
  const H = p.canvas.height
  const draw = (nowIso: string) => {
    const c = p.canvas.getContext('2d')!
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowIso))
    const min = Number(parts.find((x) => x.type === 'hour')?.value) * 60 + Number(parts.find((x) => x.type === 'minute')?.value)
    const live = (min >= 360 && min <= 420) ? '06:30' : (min >= 1201 && min <= 1260) ? '20:30' : null
    const next = min < 390 ? '06:30' : min < 1230 ? '20:30' : '06:30'
    c.fillStyle = '#10181b'
    c.fillRect(0, 0, W, H)
    c.fillStyle = live ? '#e3b517' : '#7f9c98'
    c.font = '700 34px system-ui, sans-serif'
    c.fillText(live ? 'Janela da reunião' : 'Próxima reunião', 40, 80)
    c.fillStyle = '#ffffff'
    c.font = '800 120px system-ui, sans-serif'
    c.fillText(live ?? next, 40, 220)
    c.fillStyle = '#9fbab6'
    c.font = '500 30px system-ui, sans-serif'
    c.fillText(((live ?? next) === '06:30' ? 'Abertura do dia' : 'Checkpoint e fecho'), 40, 280)
    c.font = '500 22px system-ui, sans-serif'
    c.fillStyle = '#6f8784'
    c.fillText('Quem está aqui vem do estado real de cada agente.', 40, 330)
    p.tex.needsUpdate = true
  }
  return draw
}

/* ---------------- juntar o que não mexe ---------------- */

/** Junta todas as malhas estáticas numa malha por material (menos chamadas de desenho). */
function mergeStatic(src: THREE.Group): THREE.Group {
  src.updateMatrixWorld(true)
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>()
  src.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const mat = o.material as THREE.Material
    let geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld)
    if (geo.index) geo = geo.toNonIndexed()
    const keep = (mat as THREE.MeshStandardMaterial).vertexColors ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv']
    for (const name of Object.keys(geo.attributes)) if (!keep.includes(name)) geo.deleteAttribute(name)
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2))
    const b = buckets.get(mat) ?? { geos: [], cast: false, receive: false }
    b.geos.push(geo)
    b.cast ||= o.castShadow
    b.receive ||= o.receiveShadow
    buckets.set(mat, b)
  })
  const out = new THREE.Group()
  for (const [mat, b] of buckets) {
    const merged = mergeGeometries(b.geos)
    for (const gg of b.geos) gg.dispose()
    if (!merged) continue
    merged.computeBoundingSphere()
    const mesh = new THREE.Mesh(merged, mat)
    mesh.castShadow = b.cast
    mesh.receiveShadow = b.receive
    if ((mat as THREE.Material).transparent) mesh.renderOrder = 2
    out.add(mesh)
  }
  src.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose())
  return out
}

export type Chair = { obj: THREE.Group; home: Vec; heading: number }

export function buildWorld() {
  const mats = makeMaterials()
  const statics = new THREE.Group()
  floors(statics, mats)
  walls(statics, mats)
  for (const a of AGENTS) desk(statics, mats, a)
  meetingRoom(statics, mats)
  lounge(statics, mats)
  atrio(statics, mats)
  officeDecor(statics, mats)
  usageRoom(statics, mats)
  const drawKpi = kpiBoard(statics, mats)
  const drawTV = meetingTV(statics, mats)
  const usage = usageBoard3d(statics, mats)
  // os quadros (canvas) não se juntam: ficam à parte para se poderem redesenhar
  const boards: THREE.Mesh[] = []
  statics.traverse((o) => o instanceof THREE.Mesh && o.userData.board && boards.push(o))
  for (const b of boards) statics.remove(b)
  const merged = mergeStatic(statics)
  const world = new THREE.Group()
  world.add(merged)
  for (const b of boards) world.add(b)

  // ecrãs dos monitores: acendem quando o agente está a trabalhar (estado real)
  const screens = {} as Record<Agent, THREE.MeshStandardMaterial>
  const uiKind: Record<Agent, 'gestao' | 'producao' | 'lab'> = { muse: 'gestao', claude: 'producao', gemini: 'lab' }
  for (const a of AGENTS) {
    const tex = screenUI(uiKind[a])
    mats.tex.push(tex)
    const sm = new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: 0.25, metalness: 0.1, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0 })
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.54), sm)
    s.position.set(DESKS[a].screen.x, 1.2, DESKS[a].screen.z + 0.4 - 0.3)
    world.add(s)
    screens[a] = sm
  }

  // cadeiras dos lugares dos agentes (mexem: rolam com o agente ao sentar)
  const chairs = new Map<string, Chair>()
  for (const a of AGENTS) {
    for (const st of ['a_trabalhar', 'em_reuniao'] as const) {
      const p = placeFor(a, st)
      const obj = p.kind === 'desk' ? officeChair(mats, a === 'muse' ? mats.chairFab : a === 'claude' ? mats.chairWarm : mats.chairFab) : meetingChair(mats)
      const heading = faceAngle(p.seat, p.face)
      obj.position.set(p.seat.x, 0, p.seat.z)
      obj.rotation.y = heading
      world.add(obj)
      chairs.set(p.key, { obj, home: p.seat, heading })
    }
  }
  // cadeira do António na sala de reuniões
  const ant = meetingChair(mats)
  ant.position.set(0, 0, 6.4)
  ant.rotation.y = Math.PI
  world.add(ant)

  const dispose = () => {
    world.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const mm = o.material as THREE.Material
        mm.dispose()
      }
    })
    for (const t of mats.tex) t.dispose()
    for (const v of Object.values(mats)) if (v instanceof THREE.Material) v.dispose()
    for (const v of Object.values(mats.floor)) v.dispose()
  }

  return { world, screens, chairs, drawKpi, drawTV, drawUsage: usage.draw, usageMesh: usage.mesh, lampShade: mats.lampShade, bulb: mats.bulb, dispose }
}
