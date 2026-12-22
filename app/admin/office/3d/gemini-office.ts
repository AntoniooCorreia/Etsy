import * as THREE from 'three'
import { GEMINI_ART, GEMINI_FLOOR_LAMP, GEMINI_PLANTS, GEMINI_RUGS, GEMINI_STUDIO, type ArtSpec, type PlantSpec, type RugSpec } from '../layout-map'

/**
 * Escritório do Gemini ("Ateliê de pesquisa"), desenhado pelo próprio Gemini: nogueira, índigo e terracota, em 4 zonas.
 * As peças são as do patch dele; aqui só se ligam ao Office atual: o mobiliário fixo junta-se no mergeStatic,
 * a cadeira rola com o avatar, o ecrã acende com o estado real e os abajures com a noite (world.ts).
 */

const mats = new Map<string, THREE.MeshStandardMaterial>()
const textures: THREE.Texture[] = []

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

function cyl(rt: number, rb: number, h: number, color: string, x = 0, y = 0, z = 0, seg = 16, extra?: Partial<THREE.MeshStandardMaterialParameters>) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color, extra))
  m.position.set(x, y, z)
  return m
}

function shadows(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true
  })
}

/** Planta de interior em vaso de terracota ou cerâmica (árvore alta ou folhagem frondosa). */
function plant(spec: PlantSpec) {
  const g = new THREE.Group()
  if (spec.kind === 'tall') {
    // vaso alto com rebordo e terra
    g.add(cyl(0.26, 0.2, 0.44, spec.pot, 0, 0.22, 0, 14))
    g.add(cyl(0.28, 0.26, 0.06, spec.pot, 0, 0.42, 0, 14))
    g.add(cyl(0.23, 0.23, 0.02, '#4a3829', 0, 0.44, 0, 12))
    // tronco e ramos de oliveira / ficus
    const trunk = cyl(0.035, 0.05, 0.82, '#6b4f3a', 0, 0.82, 0, 8)
    trunk.rotation.z = 0.06
    g.add(trunk)
    const branch = cyl(0.022, 0.03, 0.42, '#6b4f3a', 0.11, 1.05, 0.04, 6)
    branch.rotation.z = -0.52
    g.add(branch)
    // copa em camadas suaves de verde-sálvia e verde-floresta
    const puffs: [number, number, number, number, string][] = [
      [0, 1.38, 0, 0.34, '#4e7552'],
      [0.24, 1.24, 0.08, 0.26, '#628a61'],
      [-0.2, 1.18, -0.09, 0.24, '#3f6445'],
      [0.08, 1.56, -0.07, 0.23, '#72996d'],
      [-0.1, 1.4, 0.18, 0.21, '#588059'],
    ]
    for (const [px, py, pz, r, col] of puffs) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(col, { flatShading: true, roughness: 0.9 }))
      leaf.position.set(px, py, pz)
      leaf.scale.set(1.08, 0.88, 1.04)
      g.add(leaf)
    }
  } else {
    // planta frondosa tipo monstera / feto em vaso cerâmico
    g.add(cyl(0.24, 0.19, 0.34, spec.pot, 0, 0.17, 0, 14))
    g.add(cyl(0.25, 0.24, 0.05, spec.pot, 0, 0.33, 0, 14))
    g.add(cyl(0.21, 0.21, 0.02, '#4a3829', 0, 0.35, 0, 12))
    const clusters: [number, number, number, number, string][] = [
      [0, 0.62, 0, 0.26, '#4c7550'],
      [0.2, 0.56, 0.14, 0.21, '#618b5f'],
      [-0.2, 0.58, 0.11, 0.2, '#3f6645'],
      [0.14, 0.64, -0.18, 0.2, '#6d9669'],
      [-0.16, 0.52, -0.16, 0.19, '#537d55'],
    ]
    for (const [px, py, pz, r, col] of clusters) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(col, { flatShading: true, roughness: 0.9 }))
      leaf.position.set(px, py, pz)
      leaf.scale.set(1.2, 0.72, 1.1)
      g.add(leaf)
    }
  }
  g.position.set(spec.x, 0, spec.z)
  return g
}

/** Pequena suculenta / planta de mesa para secretárias e aparadores. */
function miniPlant(x: number, y: number, z: number, pot = '#d7c8b4') {
  const g = new THREE.Group()
  g.add(cyl(0.085, 0.068, 0.13, pot, 0, 0.065, 0, 10))
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), mat('#5f8a60', { flatShading: true, roughness: 0.9 }))
  crown.position.set(0, 0.18, 0)
  crown.scale.set(1.15, 0.82, 1.15)
  g.add(crown)
  g.position.set(x, y, z)
  return g
}

/** Tapete tecido procedural (textura leve em canvas com padrão geométrico e franjas). */
function rugMesh(spec: RugSpec) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const c = canvas.getContext('2d')!
  c.fillStyle = spec.base
  c.fillRect(0, 0, 256, 256)

  // textura subtil de tecido
  c.fillStyle = 'rgba(90, 70, 50, 0.045)'
  for (let y = 0; y < 256; y += 6) c.fillRect(0, y, 256, 2)
  c.fillStyle = 'rgba(255, 250, 242, 0.06)'
  for (let x = 0; x < 256; x += 8) c.fillRect(x, 0, 2, 256)

  // moldura interior
  c.strokeStyle = spec.trim
  c.lineWidth = 7
  c.strokeRect(18, 18, 220, 220)

  if (spec.pattern === 'observatory') {
    // padrão geométrico quente de ateliê: moldura sálvia + órbitas sutis em índigo e latão
    c.strokeStyle = spec.accent
    c.lineWidth = 10
    c.strokeRect(30, 30, 196, 196)
    c.strokeStyle = spec.trim
    c.lineWidth = 5
    c.beginPath()
    c.arc(128, 128, 68, 0, Math.PI * 2)
    c.stroke()
    c.strokeStyle = '#cfa255'
    c.lineWidth = 3.5
    c.beginPath()
    c.arc(128, 128, 44, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = spec.accent
    for (const [px, py] of [
      [128, 60],
      [196, 128],
      [128, 196],
      [60, 128],
    ]) {
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fill()
    }
    c.fillStyle = '#cfa255'
    c.beginPath()
    c.arc(128, 128, 10, 0, Math.PI * 2)
    c.fill()
  } else {
    // tapete de recanto com arco terracota orgânico e filete dourado
    c.fillStyle = spec.accent
    c.beginPath()
    c.arc(128, 196, 76, Math.PI, 0)
    c.fill()
    c.fillStyle = spec.base
    c.beginPath()
    c.arc(128, 196, 44, Math.PI, 0)
    c.fill()
    c.fillStyle = spec.trim
    c.fillRect(42, 46, 172, 10)
    c.beginPath()
    c.arc(128, 86, 14, 0, Math.PI * 2)
    c.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)
  const g = new THREE.Group()
  const matRug = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 })
  const top = new THREE.Mesh(new THREE.BoxGeometry(spec.w, 0.022, spec.d), matRug)
  top.position.set(0, 0.015, 0)
  g.add(top)
  // pequenas franjas quentes nas pontas
  for (const sx of [-1, 1]) {
    g.add(box(0.08, 0.012, spec.d - 0.14, '#efe5d4', sx * (spec.w / 2 + 0.04), 0.01, 0, { roughness: 0.98 }))
  }
  g.position.set(spec.x, 0, spec.z)
  return g
}

/** Quadro de arte emoldurado (canvas procedural leve), montado na parede do fundo. */
function artMesh(spec: ArtSpec) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 192
  const c = canvas.getContext('2d')!
  // passe-partout creme
  c.fillStyle = '#f6efe4'
  c.fillRect(0, 0, 256, 192)
  // área da obra
  const ix = 22
  const iy = 18
  const iw = 212
  const ih = 156
  c.fillStyle = '#efe5d5'
  c.fillRect(ix, iy, iw, ih)

  c.save()
  c.beginPath()
  c.rect(ix, iy, iw, ih)
  c.clip()

  if (spec.motif === 'celestial') {
    c.fillStyle = '#2d3654'
    c.fillRect(ix, iy, iw, ih)
    c.strokeStyle = '#d9b578'
    c.lineWidth = 3
    c.beginPath()
    c.arc(128, 96, 54, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = '#f3cc7a'
    c.beginPath()
    c.arc(128, 96, 26, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#2d3654'
    c.beginPath()
    c.arc(140, 88, 22, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#f6efe4'
    c.beginPath()
    c.arc(82, 64, 5, 0, Math.PI * 2)
    c.arc(176, 128, 4, 0, Math.PI * 2)
    c.fill()
  } else {
    c.fillStyle = '#f5e4cf'
    c.fillRect(ix, iy, iw, ih)
    c.fillStyle = '#e69f5c'
    c.beginPath()
    c.arc(128, 128, 56, Math.PI, 0)
    c.fill()
    c.fillStyle = '#c86b4a'
    c.beginPath()
    c.arc(128, 128, 34, Math.PI, 0)
    c.fill()
    c.fillStyle = '#48578a'
    c.fillRect(ix, 128, iw, 48)
    c.fillStyle = '#f0c574'
    c.fillRect(62, 142, 132, 6)
    c.fillRect(84, 155, 88, 5)
  }
  c.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)
  const g = new THREE.Group()

  const frameGroup = new THREE.Group()
  frameGroup.add(box(spec.w + 0.1, spec.h + 0.1, 0.055, spec.frame, 0, 0, 0, { roughness: 0.7 }))
  const artPlane = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }))
  artPlane.position.z = 0.03
  frameGroup.add(artPlane)

  frameGroup.position.set(0, 1.3, 0.05)
  g.add(frameGroup)
  // pequena luz de quadro em latão quente por cima
  g.add(box(spec.w * 0.48, 0.035, 0.07, '#c79c52', 0, 1.3 + spec.h / 2 + 0.12, 0.09, { roughness: 0.35, metalness: 0.35 }))

  g.position.set(spec.x, 0, spec.z)
  return g
}

/** Candeeiro de pé de arco em latão sobre plinto de travertino (recanto de leitura do Gemini). */
function archedFloorLamp(x: number, z: number, shadeMat: THREE.MeshStandardMaterial) {
  const g = new THREE.Group()
  // base pesada em travertino creme
  g.add(cyl(0.22, 0.24, 0.14, GEMINI_STUDIO.palette.travertine, 0, 0.07, 0, 16, { roughness: 0.85 }))
  // haste em arco elegante de latão curvando sobre a poltrona
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.14, 0),
    new THREE.Vector3(0, 1.38, 0.02),
    new THREE.Vector3(-0.22, 1.88, 0.34),
    new THREE.Vector3(-0.48, 1.82, 0.68),
  ])
  const arc = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 18, 0.02, 8, false),
    mat(GEMINI_STUDIO.palette.brass, { roughness: 0.35, metalness: 0.4 }),
  )
  g.add(arc)
  // abajur cilíndrico em linho quente pendurado na ponta do arco
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.28, 16), shadeMat)
  shade.position.set(-0.48, 1.66, 0.68)
  g.add(shade)
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 14), mat('#ffe6b8', { emissive: '#ffbe6b', emissiveIntensity: 0.95 }))
  glow.rotation.x = Math.PI / 2
  glow.position.set(-0.48, 1.53, 0.68)
  g.add(glow)
  g.position.set(x, 0, z)
  return g
}

/** Candeeiro de secretária tipo cogumelo / cúpula quente. */
function deskLamp(x: number, y: number, z: number, shadeMat: THREE.MeshStandardMaterial) {
  const g = new THREE.Group()
  g.add(cyl(0.08, 0.095, 0.025, '#c49b59', 0, 0.012, 0, 12, { roughness: 0.4, metalness: 0.35 }))
  g.add(cyl(0.018, 0.02, 0.22, '#c49b59', 0, 0.12, 0, 8, { roughness: 0.4, metalness: 0.35 }))
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), shadeMat)
  dome.position.set(0, 0.22, 0)
  g.add(dome)
  g.position.set(x, y, z)
  return g
}

/**
 * Escritório próprio do Gemini ("Ateliê de pesquisa"):
 * Warm Japandi / Mid-Century em nogueira caramelo, veludo índigo meia-noite, travertino creme, latão escovado e verde botânico.
 */
function geminiOffice(lampShadeMat: THREE.MeshStandardMaterial) {
  const g = new THREE.Group()
  const p = GEMINI_STUDIO.palette

  // 1. Parede traseira acústica em ripado de nogueira com feltro escuro e luz indireta suave no topo
  const aw = GEMINI_STUDIO.acousticWall
  g.add(box(aw.w, 1.78, 0.025, p.felt, aw.x, 0.99, aw.z, { roughness: 0.96 }))
  const slatCount = 19
  for (let i = 0; i < slatCount; i++) {
    const sx = aw.x - aw.w / 2 + 0.1 + (i * (aw.w - 0.2)) / (slatCount - 1)
    g.add(box(0.085, 1.78, 0.045, p.walnut, sx, 0.99, aw.z + 0.022, { roughness: 0.72 }))
  }
  // fita de luz quente indireta no remate superior do painel acústico (só emissivo, zero luz extra)
  g.add(box(aw.w - 0.08, 0.025, 0.03, '#ffe2ad', aw.x, 1.88, aw.z + 0.04, { emissive: '#ffbe6b', emissiveIntensity: 0.55, roughness: 0.4 }))

  // 2. Secretária em L esculpida em nogueira caramelo com pés afunilados e ponteiras de latão
  const dm = GEMINI_STUDIO.deskMain
  const dw = GEMINI_STUDIO.deskWing
  g.add(box(dm.w, 0.075, dm.d, p.walnut, dm.x, 0.74, dm.z, { roughness: 0.68 }))
  g.add(box(dw.w, 0.075, dw.d, p.walnut, dw.x, 0.74, dw.z, { roughness: 0.68 }))
  // avental recuado de nogueira escura
  g.add(box(dm.w - 0.26, 0.05, dm.d - 0.26, p.walnutDark, dm.x, 0.68, dm.z, { roughness: 0.8 }))
  g.add(box(dw.w - 0.2, 0.05, dw.d - 0.24, p.walnutDark, dw.x, 0.68, dw.z, { roughness: 0.8 }))
  const deskLegs: [number, number][] = [
    [dm.x + dm.w / 2 - 0.16, dm.z - dm.d / 2 + 0.12],
    [dm.x + dm.w / 2 - 0.16, dm.z + dm.d / 2 - 0.12],
    [dw.x - dw.w / 2 + 0.14, dm.z - dm.d / 2 + 0.12],
    [dw.x - dw.w / 2 + 0.12, dw.z + dw.d / 2 - 0.14],
    [dw.x + dw.w / 2 - 0.12, dw.z + dw.d / 2 - 0.14],
  ]
  for (const [lx, lz] of deskLegs) {
    g.add(cyl(0.032, 0.022, 0.62, p.walnutDark, lx, 0.4, lz, 10))
    g.add(cyl(0.022, 0.019, 0.11, p.brass, lx, 0.055, lz, 10, { roughness: 0.35, metalness: 0.4 }))
  }

  // tapete de secretária em linho creme + teclado mecânico creme com teclas de acento índigo + rato
  g.add(box(1.28, 0.012, 0.48, p.cream, dm.x, 0.784, dm.z + 0.18, { roughness: 0.95 }))
  g.add(box(0.54, 0.022, 0.18, '#f6f0e4', dm.x - 0.08, 0.798, dm.z + 0.2, { roughness: 0.7 }))
  g.add(box(0.06, 0.024, 0.04, p.indigo, dm.x - 0.3, 0.8, dm.z + 0.16))
  g.add(box(0.08, 0.024, 0.04, p.terracotta, dm.x + 0.12, 0.8, dm.z + 0.22))
  g.add(box(0.08, 0.024, 0.12, '#e6dfd3', dm.x + 0.36, 0.798, dm.z + 0.21, { roughness: 0.65 }))

  // suporte elevatório em nogueira + monitor ultrawide elegante
  g.add(box(1.48, 0.09, 0.28, '#775236', dm.x, 0.822, dm.z - 0.28, { roughness: 0.7 }))
  g.add(box(0.28, 0.032, 0.2, p.cream, dm.x - 0.42, 0.795, dm.z - 0.26))
  g.add(box(1.44, 0.6, 0.028, '#292522', dm.x, 1.2, dm.z - 0.3))
  g.add(cyl(0.028, 0.034, 0.34, p.brass, dm.x, 1.0, dm.z - 0.3, 10, { roughness: 0.35, metalness: 0.4 }))
  g.add(box(0.36, 0.02, 0.18, p.brass, dm.x, 0.875, dm.z - 0.28, { roughness: 0.35, metalness: 0.4 }))

  // asa esquerda do L: tablet de pesquisa inclinado em dock, caneta em latão e caderno de linho aberto
  const tabletGroup = new THREE.Group()
  const tabletBody = box(0.42, 0.3, 0.024, p.indigoDeep, 0, 0.16, 0, { roughness: 0.45, metalness: 0.15 })
  tabletBody.rotation.x = -0.34
  const tabletFace = box(0.37, 0.25, 0.012, '#dde6fa', 0, 0.16, 0.016, { emissive: '#6a82d6', emissiveIntensity: 0.28, roughness: 0.3 })
  tabletFace.rotation.x = -0.34
  tabletGroup.add(box(0.3, 0.025, 0.16, p.walnutDark, 0, 0.015, -0.02), tabletBody, tabletFace)
  tabletGroup.position.set(dw.x + 0.1, 0.778, -5.75)
  tabletGroup.rotation.y = 1.04
  g.add(tabletGroup)
  // caderno aberto e caneta em latão na asa esquerda
  g.add(box(0.36, 0.026, 0.46, '#f6efe2', dw.x + 0.04, 0.79, -4.92))
  g.add(box(0.02, 0.018, 0.24, p.brass, dw.x + 0.25, 0.794, -4.92, { roughness: 0.35, metalness: 0.4 }))

  // caneca cerâmica terracota em base de cortiça + candeeiro cogumelo em latão + suculenta no canto do L
  g.add(cyl(0.068, 0.068, 0.012, '#b99364', 7.22, 0.783, dm.z + 0.16, 12))
  g.add(cyl(0.048, 0.042, 0.1, p.terracotta, 7.22, 0.835, dm.z + 0.16, 12, { roughness: 0.55 }))
  g.add(cyl(0.041, 0.041, 0.01, '#6f8760', 7.22, 0.882, dm.z + 0.16, 10))
  g.add(deskLamp(7.35, 0.778, -6.58, lampShadeMat))
  g.add(miniPlant(4.78, 0.778, -6.56, p.travertine))

  // 3. Aparador biblioteca, bar de chá e gira-discos em vinil (Nordeste) + prateleiras flutuantes
  const cr = GEMINI_STUDIO.credenza
  const cred = new THREE.Group()
  cred.add(box(cr.w, 0.54, cr.d, p.walnut, 0, 0.44, 0, { roughness: 0.7 }))
  // tampo em travertino creme
  cred.add(box(cr.w + 0.06, 0.055, cr.d + 0.06, p.travertine, 0, 0.74, 0, { roughness: 0.8 }))
  // ripas sutis e puxadores em latão na frente
  for (const px of [-0.48, 0.48]) {
    cred.add(box(0.035, 0.18, 0.03, p.brass, px, 0.46, cr.d / 2 + 0.015, { roughness: 0.35, metalness: 0.4 }))
  }
  for (const dx of [-cr.w / 2 + 0.18, cr.w / 2 - 0.18]) {
    for (const dz of [-0.2, 0.2]) {
      cred.add(cyl(0.024, 0.018, 0.17, p.walnutDark, dx, 0.085, dz, 8))
    }
  }
  // livros verticais de pesquisa
  const libColors = [p.indigo, p.terracotta, p.sage, '#d8a248', p.cream, '#6c5a4b']
  libColors.forEach((col, i) => {
    cred.add(box(0.065, 0.22 + (i % 2) * 0.045, 0.24, col, -0.84 + i * 0.08, 0.87 + (i % 2) * 0.02, -0.04))
  })
  // gira-discos de vinil em nogueira (ambiente lo-fi para foco profundo)
  cred.add(box(0.46, 0.075, 0.38, '#5a402e', 0.04, 0.805, 0.0, { roughness: 0.7 }))
  cred.add(cyl(0.145, 0.145, 0.015, '#1e1d1c', 0.0, 0.85, 0.0, 18, { roughness: 0.4 }))
  cred.add(cyl(0.045, 0.045, 0.018, p.terracotta, 0.0, 0.853, 0.0, 12))
  cred.add(box(0.018, 0.018, 0.22, p.brass, 0.2, 0.865, -0.02, { roughness: 0.35, metalness: 0.4 }))
  // tabuleiro de chá artesanal em bambu + bule cerâmico + duas chávenas
  cred.add(box(0.44, 0.02, 0.3, p.oak, 0.68, 0.778, 0.02, { roughness: 0.78 }))
  cred.add(cyl(0.075, 0.09, 0.13, p.cream, 0.62, 0.85, -0.02, 12, { roughness: 0.55 }))
  cred.add(cyl(0.045, 0.045, 0.025, p.walnut, 0.62, 0.92, -0.02, 10))
  cred.add(cyl(0.032, 0.028, 0.06, p.terracotta, 0.79, 0.818, 0.06, 10))
  cred.add(cyl(0.032, 0.028, 0.06, p.sage, 0.79, 0.818, -0.05, 10))
  cred.position.set(cr.x, 0, cr.z)
  g.add(cred)

  // prateleiras flutuantes de nogueira acima da ponta direita do aparador
  const sh = GEMINI_STUDIO.shelves
  for (const sy of [1.1, 1.52]) {
    g.add(box(sh.w, 0.045, sh.d, p.walnut, sh.x, sy, sh.z, { roughness: 0.7 }))
  }
  g.add(box(0.24, 0.04, 0.18, p.indigo, sh.x - 0.2, 1.145, sh.z + 0.01))
  g.add(box(0.2, 0.035, 0.16, p.cream, sh.x - 0.2, 1.182, sh.z + 0.01))
  g.add(cyl(0.055, 0.075, 0.16, p.terracotta, sh.x + 0.22, 1.2, sh.z + 0.01, 12))
  g.add(miniPlant(sh.x - 0.16, 1.545, sh.z + 0.01, p.cream))
  g.add(box(0.055, 0.19, 0.16, p.sage, sh.x + 0.18, 1.635, sh.z + 0.01))
  g.add(box(0.055, 0.16, 0.16, '#d8a248', sh.x + 0.25, 1.62, sh.z + 0.01))

  // 4. Recanto de leitura e ideação (Sudeste): poltrona em veludo índigo + pufe bouclé + mesa travertino
  const lc = GEMINI_STUDIO.loungeChair
  const loungeChair = new THREE.Group()
  loungeChair.add(box(0.88, 0.24, 0.82, p.indigo, 0, 0.3, 0, { roughness: 0.92 }))
  loungeChair.add(box(0.88, 0.56, 0.2, p.indigo, 0, 0.64, -0.32, { roughness: 0.92 }))
  // braços esculpidos em nogueira + pernas mid-century
  for (const dx of [-0.46, 0.46]) {
    loungeChair.add(box(0.08, 0.08, 0.84, p.walnut, dx, 0.54, 0, { roughness: 0.68 }))
    loungeChair.add(box(0.07, 0.34, 0.08, p.walnut, dx, 0.37, 0.36, { roughness: 0.7 }))
    loungeChair.add(box(0.07, 0.34, 0.08, p.walnut, dx, 0.37, -0.36, { roughness: 0.7 }))
  }
  for (const dx of [-0.42, 0.42]) {
    for (const dz of [-0.34, 0.34]) {
      loungeChair.add(cyl(0.028, 0.02, 0.2, p.walnutDark, dx, 0.1, dz, 8))
    }
  }
  // almofada lombar terracota + manta creme dobrada sobre o braço
  const lumbar = box(0.42, 0.28, 0.13, p.terracotta, -0.08, 0.54, -0.14, { roughness: 0.94 })
  lumbar.rotation.z = 0.14
  lumbar.rotation.x = -0.2
  loungeChair.add(lumbar)
  loungeChair.add(box(0.16, 0.32, 0.46, p.cream, 0.46, 0.48, 0.06, { roughness: 0.96 }))
  loungeChair.position.set(lc.x, 0, lc.z)
  loungeChair.rotation.y = -0.98
  g.add(loungeChair)

  // pufe redondo em bouclé creme com rodapé de nogueira
  const ot = GEMINI_STUDIO.ottoman
  g.add(cyl(0.34, 0.34, 0.3, p.cream, ot.x, 0.21, ot.z, 18, { roughness: 0.96 }))
  g.add(cyl(0.32, 0.32, 0.06, p.walnut, ot.x, 0.03, ot.z, 18, { roughness: 0.72 }))

  // mesa lateral redonda em travertino + pedestal canelado de nogueira + livro + vela âmbar
  const st = GEMINI_STUDIO.sideTable
  g.add(cyl(0.36, 0.36, 0.055, p.travertine, st.x, 0.49, st.z, 20, { roughness: 0.8 }))
  g.add(cyl(0.11, 0.13, 0.44, p.walnut, st.x, 0.24, st.z, 12, { roughness: 0.72 }))
  g.add(cyl(0.2, 0.22, 0.03, p.walnutDark, st.x, 0.015, st.z, 14))
  g.add(box(0.22, 0.032, 0.28, p.indigo, st.x - 0.08, 0.534, st.z + 0.02))
  g.add(cyl(0.044, 0.04, 0.085, p.cream, st.x + 0.14, 0.56, st.z - 0.06, 10))
  g.add(cyl(0.038, 0.038, 0.07, '#e6a64c', st.x + 0.06, 0.553, st.z + 0.15, 10, { emissive: '#ffae42', emissiveIntensity: 0.45 }))

  // 5. Estante baixa de entrada + globo celestial em latão (Sudoeste, abaixo da parede divisória)
  const eb = GEMINI_STUDIO.entryBench
  const bench = new THREE.Group()
  bench.add(box(eb.w, 0.05, eb.d, p.walnut, 0, 0.58, 0, { roughness: 0.7 }))
  bench.add(box(eb.w, 0.05, eb.d, p.walnut, 0, 0.12, 0, { roughness: 0.72 }))
  for (const dz of [-eb.d / 2 + 0.05, 0, eb.d / 2 - 0.05]) {
    bench.add(box(eb.w - 0.04, 0.46, 0.05, p.walnut, 0, 0.35, dz, { roughness: 0.72 }))
  }
  for (const dx of [-0.2, 0.2]) {
    for (const dz of [-eb.d / 2 + 0.14, eb.d / 2 - 0.14]) {
      bench.add(cyl(0.022, 0.016, 0.1, p.walnutDark, dx, 0.05, dz, 8))
    }
  }
  // cestos tecidos quentes nos nichos inferiores
  bench.add(box(0.42, 0.28, 0.58, '#d9c5a7', 0.02, 0.29, -0.44, { roughness: 0.94 }))
  bench.add(box(0.42, 0.28, 0.58, '#d2bc9c', 0.02, 0.29, 0.44, { roughness: 0.94 }))
  // globo celestial com meridiano em latão + esfera índigo + livros de arte + jarra creme
  const globe = new THREE.Group()
  globe.add(cyl(0.09, 0.11, 0.03, p.brass, 0, 0.015, 0, 12, { roughness: 0.35, metalness: 0.4 }))
  globe.add(cyl(0.018, 0.02, 0.09, p.brass, 0, 0.07, 0, 8, { roughness: 0.35, metalness: 0.4 }))
  const meridian = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.014, 8, 22, Math.PI * 1.15),
    mat(p.brass, { roughness: 0.35, metalness: 0.4 }),
  )
  meridian.position.y = 0.23
  meridian.rotation.z = -0.35
  globe.add(meridian)
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), mat('#394878', { roughness: 0.55 }))
  sphere.position.y = 0.23
  globe.add(sphere)
  const equator = new THREE.Mesh(
    new THREE.TorusGeometry(0.128, 0.008, 6, 20),
    mat(p.brass, { roughness: 0.35, metalness: 0.4 }),
  )
  equator.position.y = 0.23
  equator.rotation.x = Math.PI / 2 + 0.22
  globe.add(equator)
  globe.position.set(0, 0.605, -0.42)
  bench.add(globe)
  // pilha de livros + jarra escultural em cerâmica
  bench.add(box(0.3, 0.04, 0.38, p.cream, 0, 0.625, 0.22))
  bench.add(box(0.26, 0.035, 0.32, p.terracotta, 0, 0.662, 0.22))
  bench.add(cyl(0.07, 0.095, 0.22, p.travertine, 0, 0.715, 0.64, 12, { roughness: 0.8 }))
  bench.position.set(eb.x, 0, eb.z)
  g.add(bench)

  return g
}

/** Cadeira executiva de assinatura: concha em nogueira curvada + estofo em veludo índigo meia-noite + latão. Rola com o Gemini. */
export function geminiChair() {
  const p = GEMINI_STUDIO.palette
  const execChair = new THREE.Group()
  execChair.add(box(0.62, 0.11, 0.58, p.indigo, 0, 0.47, 0, { roughness: 0.9 }))
  execChair.add(box(0.6, 0.54, 0.09, p.indigo, 0, 0.78, -0.23, { roughness: 0.9 }))
  // concha exterior em nogueira quente
  execChair.add(box(0.64, 0.58, 0.045, p.walnut, 0, 0.79, -0.29, { roughness: 0.65 }))
  for (const dx of [-0.3, 0.3]) {
    execChair.add(box(0.075, 0.065, 0.44, p.walnut, dx, 0.65, -0.02, { roughness: 0.68 }))
    execChair.add(cyl(0.018, 0.018, 0.18, p.brass, dx, 0.55, 0.12, 8, { roughness: 0.35, metalness: 0.4 }))
  }
  execChair.add(cyl(0.038, 0.044, 0.42, p.walnutDark, 0, 0.22, 0, 10))
  execChair.add(cyl(0.28, 0.3, 0.035, p.brass, 0, 0.02, 0, 14, { roughness: 0.38, metalness: 0.38 }))
  shadows(execChair)
  return execChair
}

/** A sala toda, menos a cadeira e o ecrã, que mexem. Os materiais e texturas são novos em cada montagem do Office. */
export function geminiRoom(lampShade: THREE.MeshStandardMaterial) {
  mats.clear()
  textures.length = 0
  const g = geminiOffice(lampShade)
  for (const r of GEMINI_RUGS) g.add(rugMesh(r))
  for (const p of GEMINI_PLANTS) g.add(plant(p))
  for (const a of GEMINI_ART) g.add(artMesh(a))
  g.add(archedFloorLamp(GEMINI_FLOOR_LAMP.x, GEMINI_FLOOR_LAMP.z, lampShade))
  shadows(g)
  return { group: g, textures: [...textures] }
}
