import * as THREE from 'three'
import type { Agent } from '@/lib/team-shared'
import { AVATAR_COLORS } from '../avatars'

/**
 * Avatar articulado (sem modelos descarregados): ancas, coluna, peito, pescoço, cabeça,
 * coxa/joelho/canela/pé e braço/cotovelo/antebraço/mão, com roupa e acessórios de cada agente.
 * A animação é procedimental (andar, sentar, levantar, escrever, respirar) e é aplicada por pose().
 * Unidades em metros: altura total ≈ 1,75 m; ancas de pé a 0,95 m.
 */

export const HIP_STAND = 0.95
export const THIGH = 0.44
export const SHIN = 0.43
export const FOOT_H = 0.07

export type Rig = {
  root: THREE.Group
  hips: THREE.Group
  spine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  head: THREE.Group
  thigh: [THREE.Group, THREE.Group]
  knee: [THREE.Group, THREE.Group]
  ankle: [THREE.Group, THREE.Group]
  shoulder: [THREE.Group, THREE.Group]
  elbow: [THREE.Group, THREE.Group]
  wrist: [THREE.Group, THREE.Group]
  blob: THREE.Mesh
  meshes: THREE.Mesh[]
}

const cache = new Map<string, THREE.MeshStandardMaterial>()
function m(color: string, rough = 0.8, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const k = `${color}|${rough}|${JSON.stringify(extra)}`
  let v = cache.get(k)
  if (!v) {
    v = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra })
    cache.set(k, v)
  }
  return v
}
export function disposeHumanoidMaterials() {
  for (const v of cache.values()) v.dispose()
  cache.clear()
}

function seg(parent: THREE.Object3D, list: THREE.Mesh[], geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  list.push(mesh)
  return mesh
}
const joint = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

/** Capsula centrada que vai de y=0 a y=-len (para membros que pendem da articulação). */
function limb(r: number, len: number) {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 6, 14)
  g.translate(0, -len / 2, 0)
  return g
}

export function buildHumanoid(agent: Agent): Rig {
  const c = AVATAR_COLORS[agent]
  const L: THREE.Mesh[] = []
  const skin = m(c.skin, 0.55)
  const top = m(c.main, agent === 'gemini' ? 0.6 : 0.85)
  const accent = m(c.accent, 0.75)
  const trousers = m(agent === 'muse' ? '#2c3442' : agent === 'claude' ? '#cdbfa8' : '#232a40', 0.85)
  const shoe = m(agent === 'claude' ? '#5b3a26' : agent === 'gemini' ? '#e9ecf2' : '#141414', 0.5)
  const hairM = m(c.hair, 0.65)

  const root = new THREE.Group()
  const hips = joint(root, 0, HIP_STAND, 0)
  // bacia
  seg(hips, L, new THREE.SphereGeometry(0.17, 18, 12), trousers, 0, -0.02, 0, 1.05, 0.62, 0.78)

  const spine = joint(hips, 0, 0.05, 0)
  // abdómen e peito (troncos de cone arredondados com Lathe)
  const torsoProfile = [
    new THREE.Vector2(0.0, 0), new THREE.Vector2(0.15, 0.0), new THREE.Vector2(0.165, 0.12), new THREE.Vector2(0.18, 0.28),
    new THREE.Vector2(0.2, 0.42), new THREE.Vector2(0.19, 0.5), new THREE.Vector2(0.12, 0.56), new THREE.Vector2(0.0, 0.58),
  ]
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 22)
  const chest = joint(spine, 0, 0.0, 0)
  seg(chest, L, torsoGeo, top, 0, 0, 0, 1.12, 1, 0.68)
  // ombros
  for (const s of [-1, 1]) seg(chest, L, new THREE.SphereGeometry(0.085, 14, 10), top, s * 0.2, 0.47, 0)

  if (agent === 'muse') {
    // sweat preta com capuz caído nas costas e bolso canguru; cordões do capuz
    const hood = seg(chest, L, new THREE.TorusGeometry(0.13, 0.055, 10, 20, Math.PI * 1.2), accent, 0, 0.5, -0.06)
    hood.rotation.set(Math.PI / 2 + 0.25, 0, Math.PI * -0.1 + Math.PI)
    seg(chest, L, new THREE.BoxGeometry(0.22, 0.12, 0.02), accent, 0, 0.13, 0.125)
    for (const s of [-1, 1]) seg(chest, L, new THREE.CylinderGeometry(0.006, 0.006, 0.16, 5), m('#d9d9d9', 0.6), s * 0.04, 0.4, 0.13)
  }
  if (agent === 'claude') {
    // gola de camisa clara por baixo da camisola
    const collar = seg(chest, L, new THREE.TorusGeometry(0.085, 0.03, 8, 18), accent, 0, 0.555, 0.01)
    collar.rotation.x = Math.PI / 2
  }
  if (agent === 'gemini') {
    // casaco com gola dupla e fecho
    for (const [y, r] of [[0.55, 0.095], [0.5, 0.115]] as const) {
      const g = seg(chest, L, new THREE.TorusGeometry(r, 0.026, 8, 20), accent, 0, y, 0)
      g.rotation.x = Math.PI / 2
    }
    seg(chest, L, new THREE.BoxGeometry(0.012, 0.44, 0.01), m('#c9d2ff', 0.3, { metalness: 0.6 }), 0, 0.26, 0.137)
  }

  const neck = joint(chest, 0, 0.56, 0)
  seg(neck, L, limb(0.055, 0.12), skin, 0, 0.1, 0.0)
  const head = joint(neck, 0, 0.1, 0.01)
  // cabeça: elipsoide, queixo, orelhas, nariz, olhos, sobrancelhas
  seg(head, L, new THREE.SphereGeometry(0.115, 24, 18), skin, 0, 0.11, 0, 0.92, 1.1, 1)
  seg(head, L, new THREE.SphereGeometry(0.07, 14, 10), skin, 0, 0.035, 0.035, 1, 0.8, 1)
  for (const s of [-1, 1]) seg(head, L, new THREE.SphereGeometry(0.026, 10, 8), skin, s * 0.105, 0.11, -0.005, 0.55, 1, 0.8)
  const nose = seg(head, L, new THREE.ConeGeometry(0.018, 0.045, 8), skin, 0, 0.1, 0.112)
  nose.rotation.x = Math.PI / 2
  for (const s of [-1, 1]) {
    seg(head, L, new THREE.SphereGeometry(0.019, 10, 8), m('#fafafa', 0.3), s * 0.04, 0.13, 0.095, 1, 0.8, 0.5)
    seg(head, L, new THREE.SphereGeometry(0.011, 8, 6), m('#2a1e17', 0.2), s * 0.04, 0.13, 0.104)
    seg(head, L, new THREE.BoxGeometry(0.04, 0.008, 0.01), hairM, s * 0.042, 0.162, 0.1)
  }
  seg(head, L, new THREE.BoxGeometry(0.04, 0.006, 0.006), m('#a25c4f', 0.5), 0, 0.055, 0.108)
  // cabelo
  if (agent === 'muse') {
    const h = seg(head, L, new THREE.SphereGeometry(0.122, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, 0, 0.125, -0.01, 0.95, 1.05, 1.05)
    h.rotation.x = -0.35
    // barba curta
    seg(head, L, new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5), m('#3a2a20', 0.9), 0, 0.06, 0.03, 1.05, 1, 1.05)
    // auscultadores com fio: arco, conchas e cabo até ao bolso
    const band = seg(head, L, new THREE.TorusGeometry(0.128, 0.012, 8, 28, Math.PI), m('#0b0b0b', 0.35), 0, 0.12, 0)
    band.rotation.z = 0
    for (const s of [-1, 1]) {
      const cup = seg(head, L, new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16), m('#111111', 0.4), s * 0.118, 0.1, 0)
      cup.rotation.z = Math.PI / 2
    }
    const cable = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([new THREE.Vector3(-0.12, 0.06, 0.01), new THREE.Vector3(-0.1, -0.1, 0.09), new THREE.Vector3(-0.06, -0.35, 0.14), new THREE.Vector3(-0.03, -0.5, 0.135)]),
      20, 0.005, 5,
    )
    seg(head, L, cable, m('#0b0b0b', 0.4))
  }
  if (agent === 'claude') {
    const h = seg(head, L, new THREE.SphereGeometry(0.125, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), hairM, 0, 0.12, -0.012, 1, 1.05, 1.08)
    h.rotation.x = -0.25
    // óculos redondos
    for (const s of [-1, 1]) {
      const lens = seg(head, L, new THREE.TorusGeometry(0.03, 0.005, 6, 18), m('#3b2a20', 0.3, { metalness: 0.4 }), s * 0.042, 0.13, 0.112)
      lens.rotation.y = 0
    }
    seg(head, L, new THREE.BoxGeometry(0.024, 0.005, 0.005), m('#3b2a20', 0.3), 0, 0.133, 0.114)
  }
  if (agent === 'gemini') {
    seg(head, L, new THREE.SphereGeometry(0.12, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 0.13, -0.005, 0.98, 0.9, 1.02)
    // viseira clara (vidro com reflexo)
    const visor = seg(head, L, new THREE.CylinderGeometry(0.122, 0.122, 0.045, 24, 1, true, -0.9, 1.8), m('#9fb2ff', 0.08, { metalness: 0.2, transparent: true, opacity: 0.55, emissive: '#3d4fd1', emissiveIntensity: 0.25 }), 0, 0.13, 0)
    visor.rotation.y = 0
  }

  // pernas
  const thigh: THREE.Group[] = []
  const knee: THREE.Group[] = []
  const ankle: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const t = joint(hips, s * 0.095, -0.04, 0)
    seg(t, L, limb(0.078, THIGH + 0.02), trousers)
    const k = joint(t, 0, -THIGH, 0)
    seg(k, L, limb(0.062, SHIN + 0.01), trousers)
    const a = joint(k, 0, -SHIN, 0)
    const sh = seg(a, L, new THREE.BoxGeometry(0.1, 0.07, 0.25), shoe, 0, -0.035, 0.05)
    sh.geometry.translate(0, 0, 0)
    seg(a, L, new THREE.BoxGeometry(0.102, 0.018, 0.252), m(agent === 'gemini' ? '#9aa3b5' : '#e8e2d6', 0.6), 0, -0.064, 0.05)
    thigh.push(t)
    knee.push(k)
    ankle.push(a)
  }
  // braços
  const shoulder: THREE.Group[] = []
  const elbow: THREE.Group[] = []
  const wrist: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const sj = joint(chest, s * 0.215, 0.46, 0)
    seg(sj, L, limb(0.058, 0.3), top)
    const e = joint(sj, 0, -0.29, 0)
    seg(e, L, limb(0.048, 0.26), top)
    // punho da manga
    seg(e, L, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12), agent === 'gemini' ? accent : top, 0, -0.245, 0)
    const w = joint(e, 0, -0.26, 0)
    seg(w, L, new THREE.SphereGeometry(0.048, 12, 10), skin, 0, -0.045, 0.005, 0.75, 1.1, 1)
    const thumb = seg(w, L, limb(0.015, 0.05), skin, 0.0, -0.02, 0.03)
    thumb.rotation.x = 0.6
    shoulder.push(sj)
    elbow.push(e)
    wrist.push(w)
  }

  // sombra de contacto (só usada na qualidade baixa, sem sombras em tempo real)
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 28),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.18, depthWrite: false }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.position.y = 0.012
  root.add(blob)

  return {
    root, hips, spine, chest, neck, head,
    thigh: thigh as [THREE.Group, THREE.Group],
    knee: knee as [THREE.Group, THREE.Group],
    ankle: ankle as [THREE.Group, THREE.Group],
    shoulder: shoulder as [THREE.Group, THREE.Group],
    elbow: elbow as [THREE.Group, THREE.Group],
    wrist: wrist as [THREE.Group, THREE.Group],
    blob,
    meshes: L,
  }
}

export type HumanoidProfile = {
  skin: string
  top: string
  topRough?: number
  accent: string
  trousers: string
  shoe: string
  sole?: string
  hair: string
  hairStyle?: 'short' | 'full' | 'long'
  beard?: boolean
  collar?: 'blazer' | 'zip' | 'cardigan' | 'hoodie'
  accessory?: 'watch' | 'headset' | 'glasses' | 'headphones_neck' | 'none'
}

/** Variante parametrizável do mesmo esqueleto articulado (reutilizada no Piso Trading). */
export function buildCustomHumanoid(p: HumanoidProfile): Rig {
  const L: THREE.Mesh[] = []
  const skin = m(p.skin, 0.55)
  const top = m(p.top, p.topRough ?? 0.78)
  const accent = m(p.accent, 0.65)
  const trousers = m(p.trousers, 0.85)
  const shoe = m(p.shoe, 0.48)
  const hairM = m(p.hair, 0.65)

  const root = new THREE.Group()
  const hips = joint(root, 0, HIP_STAND, 0)
  seg(hips, L, new THREE.SphereGeometry(0.17, 18, 12), trousers, 0, -0.02, 0, 1.05, 0.62, 0.78)

  const spine = joint(hips, 0, 0.05, 0)
  const torsoProfile = [
    new THREE.Vector2(0.0, 0), new THREE.Vector2(0.15, 0.0), new THREE.Vector2(0.165, 0.12), new THREE.Vector2(0.18, 0.28),
    new THREE.Vector2(0.2, 0.42), new THREE.Vector2(0.19, 0.5), new THREE.Vector2(0.12, 0.56), new THREE.Vector2(0.0, 0.58),
  ]
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 22)
  const chest = joint(spine, 0, 0.0, 0)
  seg(chest, L, torsoGeo, top, 0, 0, 0, 1.12, 1, 0.68)
  for (const s of [-1, 1]) seg(chest, L, new THREE.SphereGeometry(0.085, 14, 10), top, s * 0.2, 0.47, 0)

  if (p.collar === 'blazer') {
    // camisa clara + lapelas discretas + lenço/detalhe no peito
    const shirt = seg(chest, L, new THREE.TorusGeometry(0.088, 0.028, 8, 18), m('#ebe6dc', 0.7), 0, 0.55, 0.012)
    shirt.rotation.x = Math.PI / 2
    seg(chest, L, new THREE.BoxGeometry(0.055, 0.22, 0.015), m('#ebe6dc', 0.7), 0, 0.43, 0.132)
    seg(chest, L, new THREE.BoxGeometry(0.048, 0.018, 0.012), accent, 0.095, 0.41, 0.134)
  } else if (p.collar === 'zip') {
    const col = seg(chest, L, new THREE.TorusGeometry(0.095, 0.028, 8, 20), accent, 0, 0.545, 0)
    col.rotation.x = Math.PI / 2
    seg(chest, L, new THREE.BoxGeometry(0.014, 0.2, 0.012), accent, 0, 0.43, 0.138)
  } else if (p.collar === 'cardigan') {
    const bl = seg(chest, L, new THREE.TorusGeometry(0.09, 0.026, 8, 18), m('#f3ebe2', 0.72), 0, 0.55, 0.01)
    bl.rotation.x = Math.PI / 2
    seg(chest, L, new THREE.BoxGeometry(0.085, 0.36, 0.014), m('#f3ebe2', 0.72), 0, 0.35, 0.133)
    for (const s of [-1, 1]) seg(chest, L, new THREE.BoxGeometry(0.014, 0.36, 0.016), accent, s * 0.05, 0.35, 0.135)
  } else if (p.collar === 'hoodie') {
    const hood = seg(chest, L, new THREE.TorusGeometry(0.13, 0.05, 10, 20, Math.PI * 1.2), top, 0, 0.5, -0.06)
    hood.rotation.set(Math.PI / 2 + 0.25, 0, Math.PI * -0.1 + Math.PI)
    for (const s of [-1, 1]) seg(chest, L, new THREE.CylinderGeometry(0.006, 0.006, 0.15, 5), accent, s * 0.04, 0.4, 0.13)
  }

  const neck = joint(chest, 0, 0.56, 0)
  seg(neck, L, limb(0.055, 0.12), skin, 0, 0.1, 0)
  const head = joint(neck, 0, 0.1, 0.01)
  seg(head, L, new THREE.SphereGeometry(0.115, 24, 18), skin, 0, 0.11, 0, 0.92, 1.1, 1)
  seg(head, L, new THREE.SphereGeometry(0.07, 14, 10), skin, 0, 0.035, 0.035, 1, 0.8, 1)
  for (const s of [-1, 1]) seg(head, L, new THREE.SphereGeometry(0.026, 10, 8), skin, s * 0.105, 0.11, -0.005, 0.55, 1, 0.8)
  const nose = seg(head, L, new THREE.ConeGeometry(0.018, 0.045, 8), skin, 0, 0.1, 0.112)
  nose.rotation.x = Math.PI / 2
  for (const s of [-1, 1]) {
    seg(head, L, new THREE.SphereGeometry(0.019, 10, 8), m('#fafafa', 0.3), s * 0.04, 0.13, 0.095, 1, 0.8, 0.5)
    seg(head, L, new THREE.SphereGeometry(0.011, 8, 6), m('#231a15', 0.2), s * 0.04, 0.13, 0.104)
    seg(head, L, new THREE.BoxGeometry(0.04, 0.008, 0.01), hairM, s * 0.042, 0.162, 0.1)
  }
  seg(head, L, new THREE.BoxGeometry(0.04, 0.006, 0.006), m('#a25c4f', 0.5), 0, 0.055, 0.108)

  if (p.hairStyle === 'long') {
    const crown = seg(head, L, new THREE.SphereGeometry(0.126, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, 0, 0.125, -0.012, 1.02, 1.06, 1.1)
    crown.rotation.x = -0.22
    // cabelo comprido nas costas e laterais
    seg(head, L, new THREE.CapsuleGeometry(0.095, 0.18, 8, 14), hairM, 0, -0.02, -0.065, 1.12, 1, 0.72)
    for (const s of [-1, 1]) seg(head, L, new THREE.CapsuleGeometry(0.036, 0.15, 6, 10), hairM, s * 0.095, 0.02, -0.01)
  } else if (p.hairStyle === 'full') {
    const h = seg(head, L, new THREE.SphereGeometry(0.125, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), hairM, 0, 0.12, -0.012, 1, 1.05, 1.08)
    h.rotation.x = -0.28
  } else {
    const h = seg(head, L, new THREE.SphereGeometry(0.121, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), hairM, 0, 0.128, -0.008, 0.96, 1.02, 1.04)
    h.rotation.x = -0.34
  }
  if (p.beard) {
    seg(head, L, new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5), hairM, 0, 0.06, 0.03, 1.05, 1, 1.05)
  }
  if (p.accessory === 'glasses') {
    const frame = m('#282b33', 0.25, { metalness: 0.65 })
    for (const s of [-1, 1]) seg(head, L, new THREE.TorusGeometry(0.029, 0.0045, 6, 18), frame, s * 0.042, 0.13, 0.112)
    seg(head, L, new THREE.BoxGeometry(0.024, 0.0045, 0.005), frame, 0, 0.133, 0.114)
  } else if (p.accessory === 'headset') {
    const black = m('#14171d', 0.32, { metalness: 0.45 })
    seg(head, L, new THREE.TorusGeometry(0.126, 0.01, 8, 26, Math.PI), black, 0, 0.12, 0)
    for (const s of [-1, 1]) {
      const cup = seg(head, L, new THREE.CylinderGeometry(0.038, 0.038, 0.026, 14), black, s * 0.116, 0.1, 0)
      cup.rotation.z = Math.PI / 2
      const ring = seg(head, L, new THREE.TorusGeometry(0.026, 0.004, 6, 16), accent, s * 0.13, 0.1, 0)
      ring.rotation.y = Math.PI / 2
    }
  } else if (p.accessory === 'headphones_neck') {
    const black = m('#181c24', 0.35, { metalness: 0.5 })
    const band = seg(chest, L, new THREE.TorusGeometry(0.11, 0.012, 8, 22, Math.PI * 1.35), black, 0, 0.545, 0.01)
    band.rotation.set(Math.PI / 2 + 0.22, 0, -Math.PI * 0.17)
    for (const s of [-1, 1]) seg(chest, L, new THREE.CylinderGeometry(0.032, 0.032, 0.024, 12), accent, s * 0.095, 0.52, 0.085)
  }

  const thigh: THREE.Group[] = []
  const knee: THREE.Group[] = []
  const ankle: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const t = joint(hips, s * 0.095, -0.04, 0)
    seg(t, L, limb(0.078, THIGH + 0.02), trousers)
    const k = joint(t, 0, -THIGH, 0)
    seg(k, L, limb(0.062, SHIN + 0.01), trousers)
    const a = joint(k, 0, -SHIN, 0)
    seg(a, L, new THREE.BoxGeometry(0.1, 0.07, 0.25), shoe, 0, -0.035, 0.05)
    seg(a, L, new THREE.BoxGeometry(0.102, 0.018, 0.252), m(p.sole ?? '#2a2f3a', 0.6), 0, -0.064, 0.05)
    thigh.push(t)
    knee.push(k)
    ankle.push(a)
  }

  const shoulder: THREE.Group[] = []
  const elbow: THREE.Group[] = []
  const wrist: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const sj = joint(chest, s * 0.215, 0.46, 0)
    seg(sj, L, limb(0.058, 0.3), top)
    const e = joint(sj, 0, -0.29, 0)
    seg(e, L, limb(0.048, 0.26), top)
    seg(e, L, new THREE.CylinderGeometry(0.05, 0.05, 0.028, 12), p.collar === 'blazer' ? m('#ebe6dc', 0.7) : top, 0, -0.245, 0)
    if (p.accessory === 'watch' && s === -1) {
      seg(e, L, new THREE.CylinderGeometry(0.052, 0.052, 0.018, 14), m('#cfa155', 0.25, { metalness: 0.85 }), 0, -0.23, 0)
    }
    const w = joint(e, 0, -0.26, 0)
    seg(w, L, new THREE.SphereGeometry(0.048, 12, 10), skin, 0, -0.045, 0.005, 0.75, 1.1, 1)
    const thumb = seg(w, L, limb(0.015, 0.05), skin, 0, -0.02, 0.03)
    thumb.rotation.x = 0.6
    shoulder.push(sj)
    elbow.push(e)
    wrist.push(w)
  }

  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 28),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.24, depthWrite: false }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.position.y = 0.012
  root.add(blob)

  return {
    root, hips, spine, chest, neck, head,
    thigh: thigh as [THREE.Group, THREE.Group],
    knee: knee as [THREE.Group, THREE.Group],
    ankle: ankle as [THREE.Group, THREE.Group],
    shoulder: shoulder as [THREE.Group, THREE.Group],
    elbow: elbow as [THREE.Group, THREE.Group],
    wrist: wrist as [THREE.Group, THREE.Group],
    blob,
    meshes: L,
  }
}

/* ------------------------------ poses ------------------------------ */

export type Pose = {
  /** 0 = de pé, 1 = sentado */
  sit: number
  /** fase do ciclo de passada (radianos) e amplitude (0 parado .. 1 andar normal) */
  phase: number
  stride: number
  /** 0..1: braços a escrever no teclado (só sentado à secretária) */
  type: number
  /** 0..1: recostado (sofá) */
  lean: number
  /** altura das ancas sentado */
  hipY: number
  /** tempo (s), para respiração e pequenos gestos */
  t: number
  /** viragem da cabeça (rad) */
  look: number
  /** 0..1: gesto de pé (só na pausa), e qual */
  emote?: number
  gesture?: 'esticar' | 'acenar'
}

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Aplica uma pose ao esqueleto. Andar: coxa ±25°, joelho dobra na fase de balanço,
 * pé acompanha o chão, ancas sobem e descem duas vezes por ciclo, bacia roda e o peito contraria,
 * braços balançam ao contrário das pernas. Sentar: ancas descem e recuam, coxas ficam horizontais
 * e as canelas descem até o pé tocar no chão.
 */
export function pose(r: Rig, p: Pose) {
  const s = ease(Math.min(1, Math.max(0, p.sit)))
  const a = p.stride * (1 - s)
  const breathe = Math.sin(p.t * 1.6) * 0.012
  for (let i = 0; i < 2; i++) {
    const ph = p.phase + (i === 0 ? 0 : Math.PI)
    const swing = Math.sin(ph)
    const forward = Math.cos(ph) // > 0: perna a ir para a frente (balanço)
    // de pé / a andar
    const thighW = -0.44 * swing * a
    const kneeW = (0.08 + 0.95 * Math.max(0, forward) * Math.max(0, Math.sin(ph + 1.2))) * a
    const ankleW = (0.25 * Math.max(0, -swing) - 0.15 * Math.max(0, forward)) * a
    // sentado: coxa horizontal; canela até ao chão
    const drop = Math.min(0.999, Math.max(0.1, (p.hipY - FOOT_H) / SHIN))
    const thighS = -Math.PI / 2 + (i === 0 ? 0.04 : -0.04)
    // canela: vertical quando o assento tem a altura certa; inclina-se para a frente num assento baixo
    const shinOut = Math.acos(drop)
    const kneeS = Math.PI / 2
    r.thigh[i].rotation.x = lerp(thighW, thighS, s)
    r.knee[i].rotation.x = lerp(kneeW, kneeS - shinOut, s)
    r.ankle[i].rotation.x = lerp(ankleW, shinOut, s)
    r.thigh[i].rotation.z = (i === 0 ? 1 : -1) * 0.03 * s
    // braços
    const armW = 0.4 * swing * a
    const elbowW = -(0.2 + 0.25 * Math.max(0, -swing)) * a - 0.12
    const typeA = -0.5 + Math.sin(p.t * 13 + i * 1.9) * 0.04
    const typeE = -1.05 + Math.sin(p.t * 17 + i) * 0.07
    const restA = lerp(-0.25, -0.15, p.lean)
    const restE = lerp(-0.9, -0.55, p.lean)
    const seatedA = lerp(restA, typeA, p.type)
    const seatedE = lerp(restE, typeE, p.type)
    r.shoulder[i].rotation.x = lerp(armW, seatedA, s)
    r.shoulder[i].rotation.z = (i === 0 ? -1 : 1) * (0.07 + 0.05 * s)
    r.elbow[i].rotation.x = lerp(elbowW, seatedE, s)
    r.wrist[i].rotation.x = lerp(0.1, p.type * 0.25, s)
    // pausa de pé: esticar os dois braços para cima, ou acenar com um
    const g = p.gesture === 'acenar' && i === 1 ? 0 : (p.emote ?? 0) * (1 - s)
    const wave = p.gesture === 'acenar'
    r.shoulder[i].rotation.x = lerp(r.shoulder[i].rotation.x, wave ? -2.5 : -2.85, g)
    r.elbow[i].rotation.x = lerp(r.elbow[i].rotation.x, wave ? -0.5 : -0.25, g)
    r.elbow[i].rotation.z = wave ? Math.sin(p.t * 9) * 0.4 * g : 0
  }
  // ancas: sobe e desce a andar, desce e recua a sentar
  const bob = 0.022 * Math.cos(p.phase * 2) * a
  r.hips.position.y = lerp(HIP_STAND + bob - 0.01 * a, p.hipY, s)
  r.hips.position.z = 0
  r.hips.rotation.y = 0.09 * Math.sin(p.phase) * a
  r.hips.rotation.z = 0.035 * Math.sin(p.phase) * a
  // tronco: contraria a bacia; inclina-se ao sentar/levantar (meio do movimento) e recosta-se no sofá
  const mid = Math.sin(Math.PI * Math.min(1, Math.max(0, p.sit))) // máximo a meio da transição
  r.spine.rotation.x = 0.06 * a + 0.38 * mid + lerp(0, lerp(0.08, -0.22, p.lean) + p.type * 0.12, s)
  if (p.gesture === 'esticar') r.spine.rotation.x -= 0.1 * (p.emote ?? 0) * (1 - s)
  r.chest.rotation.y = -0.12 * Math.sin(p.phase) * a
  r.chest.scale.set(1, 1 + breathe, 1 + breathe)
  r.neck.rotation.x = -0.05 * a - 0.25 * mid + lerp(0, p.type * -0.08 + p.lean * 0.15, s)
  r.head.rotation.y = p.look
}
