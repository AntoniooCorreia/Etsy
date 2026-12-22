import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { CLAUDE_ART, CLAUDE_PLANTS, CLAUDE_RUGS, CLAUDE_STUDIO, type ArtSpec, type PlantSpec, type RugSpec } from '../layout-map'
import { fabric, woodPanel } from './textures'

/**
 * Estúdio de Produção do Claude ("Estúdio de produção"):
 * Identidade Nórdico-Editorial artesanal: carvalho mel, verde pinho profundo, pedra calcária, argila terracota e bronze escovado.
 *  - Zona 1 (Centro-Norte): secretária de produção em carvalho mel, monitor principal 27" + monitor vertical de código/provas em braço duplo de bronze,
 *    par de colunas de referência, mesa digitalizadora, teclado mecânico, candeeiro arquiteto e painel acústico ripado com luz indireta quente e provas emolduradas
 *  - Zona 2 (Oeste): estante de arquivo e amostras + bancada de provas editoriais em pedra calcária
 *  - Zona 3 (Este): recanto criativo com daybed em lã verde-pinho, almofadas em argila/linho, mesa lateral canelada em pedra calcária e candeeiro de pé em bronze
 *  - Zona 4 (Nordeste / Sudoeste): estação de café pour-over (V60 + chaleira pescoço-de-ganso) com prateleiras flutuantes + consola baixa de entrada com cestos tecidos e 3 plantas esculturais.
 */

const P = CLAUDE_STUDIO.palette

type LocalMats = {
  oak: THREE.MeshStandardMaterial
  oakDark: THREE.MeshStandardMaterial
  pineFab: THREE.MeshStandardMaterial
  pineFelt: THREE.MeshStandardMaterial
  pineLight: THREE.MeshStandardMaterial
  limestone: THREE.MeshStandardMaterial
  clay: THREE.MeshStandardMaterial
  linen: THREE.MeshStandardMaterial
  bronze: THREE.MeshStandardMaterial
  slate: THREE.MeshStandardMaterial
  slateSoft: THREE.MeshStandardMaterial
  paper: THREE.MeshStandardMaterial
  cork: THREE.MeshStandardMaterial
  amberHalo: THREE.MeshStandardMaterial
  soil: THREE.MeshStandardMaterial
  potClay: THREE.MeshStandardMaterial
  potPine: THREE.MeshStandardMaterial
  potStone: THREE.MeshStandardMaterial
  leafMain: THREE.MeshStandardMaterial
  leafSoft: THREE.MeshStandardMaterial
  leafDeep: THREE.MeshStandardMaterial
  basket: THREE.MeshStandardMaterial
  carafeGlass: THREE.MeshPhysicalMaterial
}

function createLocalMaterials(textures: THREE.Texture[]): LocalMats {
  const oakTex = woodPanel(P.oak, 256)
  const pineTex = fabric(P.pine, 128)
  const linenTex = fabric(P.linen, 128)
  textures.push(oakTex.map, oakTex.normal, pineTex.map, pineTex.normal, linenTex.map, linenTex.normal)
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...p })
  return {
    oak: std({ map: oakTex.map, normalMap: oakTex.normal, roughness: 0.5, metalness: 0.02 }),
    oakDark: std({ color: P.oakDark, roughness: 0.62, metalness: 0.02 }),
    pineFab: std({ map: pineTex.map, normalMap: pineTex.normal, roughness: 0.94 }),
    pineFelt: std({ color: '#1d362f', roughness: 0.96 }),
    pineLight: std({ color: P.pineLight, roughness: 0.88 }),
    limestone: std({ color: P.limestone, roughness: 0.7 }),
    clay: std({ color: P.clay, roughness: 0.78 }),
    linen: std({ map: linenTex.map, normalMap: linenTex.normal, roughness: 0.94 }),
    bronze: std({ color: P.bronze, roughness: 0.34, metalness: 0.65 }),
    slate: std({ color: P.slate, roughness: 0.42, metalness: 0.28 }),
    slateSoft: std({ color: '#333a3e', roughness: 0.55, metalness: 0.12 }),
    paper: std({ color: '#faf6ee', roughness: 0.92 }),
    cork: std({ color: '#b78e60', roughness: 0.88 }),
    amberHalo: std({ color: '#ffe5bd', emissive: '#ffbc66', emissiveIntensity: 0.65, roughness: 0.35 }),
    soil: std({ color: '#3b2b20', roughness: 1 }),
    potClay: std({ color: P.clay, roughness: 0.76 }),
    potPine: std({ color: P.pine, roughness: 0.48 }),
    potStone: std({ color: P.linen, roughness: 0.72 }),
    leafMain: std({ color: '#4c7554', roughness: 0.82, flatShading: true }),
    leafSoft: std({ color: '#638c68', roughness: 0.84, flatShading: true }),
    leafDeep: std({ color: '#375c43', roughness: 0.82, flatShading: true }),
    basket: std({ color: '#d7c2a3', roughness: 0.94 }),
    carafeGlass: new THREE.MeshPhysicalMaterial({ color: '#e4f0ee', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false }),
  }
}

function addBox(
  g: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  r = 0,
) {
  const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}

function addCyl(
  g: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  seg = 16,
) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}

/* ---------------- texturas dos ecrãs (Display 27" + Monitor vertical) ---------------- */

function mainDisplayTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 288
  const c = cv.getContext('2d')!
  c.fillStyle = '#151c1c'
  c.fillRect(0, 0, 512, 288)
  // barra superior editorial
  c.fillStyle = '#1c2625'
  c.fillRect(0, 0, 512, 22)
  for (let i = 0; i < 3; i++) {
    c.fillStyle = ['#d47459', '#dfb35c', '#5ca67d'][i]
    c.beginPath()
    c.arc(14 + i * 11, 11, 3.2, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = '#a4bab3'
  c.font = '600 10px system-ui, sans-serif'
  c.fillText('CLAUDE · ESTÚDIO DE PRODUÇÃO & PROVAS', 54, 15)

  // coluna esquerda: árvore de ficheiros / templates
  c.fillStyle = '#182120'
  c.fillRect(0, 22, 92, 266)
  for (let i = 0; i < 9; i++) {
    c.fillStyle = i === 2 ? '#263d37' : '#1f2b29'
    c.fillRect(10, 34 + i * 24, 72, 16)
    c.fillStyle = i === 2 ? '#e0a96d' : '#6f8780'
    c.fillRect(16, 40 + i * 24, 34 + (i % 3) * 10, 4)
  }

  // centro: código limpo de produto/layout
  c.fillStyle = '#121919'
  c.fillRect(102, 32, 232, 244)
  const codePalette = ['#d89b6a', '#7cc4a0', '#e3c478', '#c87e65', '#9ab5b0']
  for (let i = 0; i < 16; i++) {
    let x = 114 + (i % 4 === 0 ? 0 : 14)
    for (let k = 0; k < 3; k++) {
      const len = 18 + ((i * 19 + k * 27) % 44)
      if (x + len > 322) break
      c.fillStyle = codePalette[(i + k) % codePalette.length]
      c.fillRect(x, 46 + i * 14, len, 5)
      x += len + 7
    }
  }

  // direita: pré-visualização da capa / ficha de produto
  c.fillStyle = '#1d2726'
  c.fillRect(344, 32, 156, 244)
  c.fillStyle = '#f3eee5'
  c.fillRect(358, 46, 128, 164)
  c.fillStyle = '#25433a'
  c.fillRect(368, 56, 108, 46)
  c.fillStyle = '#c46d4e'
  c.beginPath()
  c.arc(422, 140, 24, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#d7c2a3'
  c.fillRect(374, 178, 96, 8)
  c.fillRect(386, 192, 72, 6)
  // barra de estado da exportação
  c.fillStyle = '#25433a'
  c.fillRect(358, 224, 128, 36)
  c.fillStyle = '#7cc4a0'
  c.fillRect(368, 236, 92, 6)
  c.fillStyle = '#d9b578'
  c.fillRect(368, 248, 54, 4)

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function portraitDisplayTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 216
  cv.height = 340
  const c = cv.getContext('2d')!
  c.fillStyle = '#131919'
  c.fillRect(0, 0, 216, 340)
  c.fillStyle = '#1c2625'
  c.fillRect(0, 0, 216, 20)
  c.fillStyle = '#7cc4a0'
  c.font = '700 10px system-ui, sans-serif'
  c.fillText('TESTES & BUILD · OK', 12, 14)

  for (let i = 0; i < 16; i++) {
    const y = 32 + i * 18
    c.fillStyle = i % 5 === 0 ? '#e0a96d' : '#7cc4a0'
    c.fillRect(14, y, 10, 6)
    c.fillStyle = '#a8beb8'
    c.fillRect(30, y, 76 + ((i * 23) % 86), 5)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/* ---------------- tapetes procedurais em linho ---------------- */

function rugMesh(spec: RugSpec, textures: THREE.Texture[]) {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 256
  const c = cv.getContext('2d')!
  c.fillStyle = spec.base
  c.fillRect(0, 0, 256, 256)

  // trama de linho natural
  c.fillStyle = 'rgba(72, 58, 42, 0.045)'
  for (let y = 0; y < 256; y += 5) c.fillRect(0, y, 256, 1.5)
  c.fillStyle = 'rgba(255, 252, 245, 0.08)'
  for (let x = 0; x < 256; x += 6) c.fillRect(x, 0, 1.5, 256)

  if (spec.pattern === 'atelier-grid') {
    // moldura arquitetónica fina em verde-pinho e filete carvalho
    c.strokeStyle = spec.accent
    c.lineWidth = 6
    c.strokeRect(16, 16, 224, 224)
    c.strokeStyle = spec.trim
    c.lineWidth = 2.5
    c.strokeRect(28, 28, 200, 200)
    c.strokeStyle = 'rgba(37, 67, 58, 0.16)'
    c.lineWidth = 2
    for (let k = 64; k < 224; k += 42) {
      c.beginPath()
      c.moveTo(28, k)
      c.lineTo(228, k)
      c.stroke()
    }
  } else {
    // trama orgânica quente em argila-terracota e pinho suave
    c.strokeStyle = spec.trim
    c.lineWidth = 5
    c.strokeRect(16, 16, 224, 224)
    c.fillStyle = 'rgba(196, 109, 78, 0.24)'
    c.beginPath()
    c.arc(128, 128, 72, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = spec.accent
    c.lineWidth = 4
    c.beginPath()
    c.arc(128, 128, 52, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = spec.base
    c.fillRect(46, 122, 164, 12)
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(spec.w, 0.018, spec.d), mat)
  mesh.position.set(0, 0.01, 0)
  mesh.receiveShadow = true
  g.add(mesh)
  // pequenas franjas de linho nas pontas Z
  const fringeMat = new THREE.MeshStandardMaterial({ color: '#e6dccb', roughness: 0.98 })
  for (const sz of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(spec.w - 0.12, 0.01, 0.06), fringeMat)
    f.position.set(0, 0.006, sz * (spec.d / 2 + 0.03))
    f.receiveShadow = true
    g.add(f)
  }
  g.position.set(spec.x, 0, spec.z)
  return g
}

/* ---------------- provas de arte / moodboard emolduradas ---------------- */

function artMesh(spec: ArtSpec, m: LocalMats, textures: THREE.Texture[]) {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 192
  const c = cv.getContext('2d')!
  c.fillStyle = '#f7f3eb'
  c.fillRect(0, 0, 256, 192)
  const ix = 22
  const iy = 18
  const iw = 212
  const ih = 156
  c.fillStyle = '#efe8db'
  c.fillRect(ix, iy, iw, ih)

  c.save()
  c.beginPath()
  c.rect(ix, iy, iw, ih)
  c.clip()
  if (spec.motif === 'atelier-arch') {
    c.fillStyle = '#25433a'
    c.beginPath()
    c.arc(106, 134, 58, Math.PI, 0)
    c.lineTo(164, 174)
    c.lineTo(48, 174)
    c.closePath()
    c.fill()
    c.fillStyle = '#c46d4e'
    c.beginPath()
    c.arc(174, 80, 28, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = '#b58958'
    c.lineWidth = 3
    c.strokeRect(44, 34, 168, 122)
  } else {
    c.fillStyle = '#e7dfd0'
    c.fillRect(ix, iy, iw, ih)
    const swatches = ['#25433a', '#3d6357', '#cfa678', '#c46d4e', '#b58958', '#22272a']
    swatches.forEach((col, i) => {
      const colX = 40 + (i % 3) * 62
      const rowY = 34 + Math.floor(i / 3) * 64
      c.fillStyle = col
      c.fillRect(colX, rowY, 48, 48)
    })
  }
  c.restore()

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)

  const g = new THREE.Group()
  addBox(g, spec.w + 0.08, spec.h + 0.08, 0.045, m.bronze, 0, 1.42, 0.02, 0.008)
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88 }))
  plane.position.set(0, 1.42, 0.045)
  g.add(plane)
  // luz de galeria discreta em bronze
  addBox(g, spec.w * 0.44, 0.026, 0.06, m.bronze, 0, 1.42 + spec.h / 2 + 0.09, 0.07, 0.008)
  g.position.set(spec.x, 0, spec.z)
  return g
}

/* ---------------- plantas esculturais ---------------- */

function plant(spec: PlantSpec, m: LocalMats) {
  const g = new THREE.Group()
  const potMat = spec.pot === P.clay ? m.potClay : spec.pot === P.pine ? m.potPine : m.potStone
  if (spec.kind === 'tall') {
    addCyl(g, 0.24, 0.19, 0.44, potMat, 0, 0.22, 0, 16)
    addCyl(g, 0.26, 0.24, 0.05, potMat, 0, 0.43, 0, 16)
    addCyl(g, 0.21, 0.21, 0.02, m.soil, 0, 0.45, 0, 12)
    const trunk = addCyl(g, 0.03, 0.044, 0.84, m.oakDark, 0, 0.84, 0, 8)
    trunk.rotation.z = spec.x < 0 ? -0.06 : 0.06
    const b1 = addCyl(g, 0.018, 0.026, 0.42, m.oakDark, spec.x < 0 ? 0.12 : -0.12, 1.06, 0.04, 6)
    b1.rotation.z = spec.x < 0 ? -0.48 : 0.48
    const crowns: [number, number, number, number, THREE.MeshStandardMaterial][] = [
      [0, 1.38, 0, 0.32, m.leafMain],
      [0.2, 1.24, 0.08, 0.24, m.leafSoft],
      [-0.2, 1.2, -0.08, 0.23, m.leafDeep],
      [0.06, 1.56, -0.06, 0.22, m.leafSoft],
      [-0.08, 1.42, 0.17, 0.2, m.leafMain],
    ]
    for (const [px, py, pz, r, lm] of crowns) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), lm)
      leaf.position.set(px, py, pz)
      leaf.scale.set(1.1, 0.86, 1.04)
      leaf.castShadow = leaf.receiveShadow = true
      g.add(leaf)
    }
  } else {
    addCyl(g, 0.22, 0.17, 0.34, potMat, 0, 0.17, 0, 16)
    addCyl(g, 0.235, 0.22, 0.045, potMat, 0, 0.33, 0, 16)
    addCyl(g, 0.19, 0.19, 0.02, m.soil, 0, 0.35, 0, 12)
    const tufts: [number, number, number, number, THREE.MeshStandardMaterial][] = [
      [0, 0.58, 0, 0.24, m.leafMain],
      [0.18, 0.54, 0.12, 0.19, m.leafSoft],
      [-0.18, 0.54, 0.1, 0.19, m.leafDeep],
      [0.12, 0.6, -0.15, 0.18, m.leafSoft],
      [-0.14, 0.5, -0.14, 0.18, m.leafMain],
    ]
    for (const [px, py, pz, r, lm] of tufts) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), lm)
      leaf.position.set(px, py, pz)
      leaf.scale.set(1.18, 0.72, 1.1)
      leaf.castShadow = leaf.receiveShadow = true
      g.add(leaf)
    }
  }
  g.position.set(spec.x, 0, spec.z)
  return g
}

function miniPlant(g: THREE.Object3D, m: LocalMats, x: number, y: number, z: number, potMat: THREE.MeshStandardMaterial) {
  const p = new THREE.Group()
  addCyl(p, 0.075, 0.06, 0.11, potMat, 0, 0.055, 0, 12)
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), m.leafSoft)
  crown.position.set(0, 0.15, 0)
  crown.scale.set(1.15, 0.8, 1.15)
  crown.castShadow = true
  p.add(crown)
  p.position.set(x, y, z)
  g.add(p)
}

/* ---------------- candeeiros ---------------- */

function architectDeskLamp(g: THREE.Object3D, m: LocalMats, shadeMat: THREE.MeshStandardMaterial, x: number, y: number, z: number) {
  const l = new THREE.Group()
  addCyl(l, 0.085, 0.095, 0.024, m.bronze, 0, 0.012, 0, 16)
  const lower = addCyl(l, 0.011, 0.013, 0.34, m.bronze, -0.04, 0.17, -0.02, 8)
  lower.rotation.z = 0.24
  const upper = addCyl(l, 0.01, 0.011, 0.32, m.bronze, 0.04, 0.39, 0.04, 8)
  upper.rotation.z = -0.68
  upper.rotation.x = 0.24
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.115, 0.11, 16), shadeMat)
  dome.position.set(0.16, 0.44, 0.09)
  dome.rotation.z = -0.25
  dome.castShadow = true
  l.add(dome)
  l.position.set(x, y, z)
  g.add(l)
}

function domeFloorLamp(g: THREE.Object3D, m: LocalMats, shadeMat: THREE.MeshStandardMaterial, x: number, z: number) {
  const l = new THREE.Group()
  // plinto em pedra calcária + haste em arco de bronze
  addCyl(l, 0.2, 0.22, 0.12, m.limestone, 0, 0.06, 0, 18)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.12, 0),
    new THREE.Vector3(0, 1.38, -0.02),
    new THREE.Vector3(-0.18, 1.84, -0.24),
    new THREE.Vector3(-0.38, 1.76, -0.44),
  ])
  const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.018, 8, false), m.bronze)
  stem.castShadow = true
  l.add(stem)
  // cúpula abajur opala/linho
  const shade = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), shadeMat)
  shade.position.set(-0.38, 1.62, -0.44)
  shade.castShadow = true
  l.add(shade)
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), m.amberHalo)
  glow.rotation.x = Math.PI / 2
  glow.position.set(-0.38, 1.54, -0.44)
  l.add(glow)
  l.position.set(x, 0, z)
  g.add(l)
}

/* ---------------- zonas principais ---------------- */

function buildWorkZone(staticG: THREE.Group, dynamicG: THREE.Group, m: LocalMats, shadeMat: THREE.MeshStandardMaterial, textures: THREE.Texture[]) {
  const s = CLAUDE_STUDIO

  // 1. Painel acústico ripado em carvalho mel sobre feltro verde-pinho + fita de luz quente indireta
  const aw = s.acousticWall
  addBox(staticG, aw.w, 1.86, 0.024, m.pineFelt, aw.x, 1.02, aw.z)
  const slats = 23
  for (let i = 0; i < slats; i++) {
    const sx = aw.x - aw.w / 2 + 0.08 + (i * (aw.w - 0.16)) / (slats - 1)
    addBox(staticG, 0.068, 1.86, 0.042, m.oak, sx, 1.02, aw.z + 0.022, 0.008)
  }
  addBox(staticG, aw.w - 0.1, 0.024, 0.028, m.amberHalo, aw.x, 1.97, aw.z + 0.04)

  // 2. Secretária de produção em carvalho mel (tampo com cantos arredondados, pés afunilados com ponteiras em bronze)
  const dm = s.deskMain
  addBox(staticG, dm.w, 0.056, dm.d, m.oak, dm.x, 0.742, dm.z, 0.022)
  addBox(staticG, dm.w - 0.24, 0.05, dm.d - 0.28, m.oakDark, dm.x, 0.69, dm.z, 0.01)
  // calha de cabos oculta
  addBox(staticG, dm.w - 0.56, 0.075, 0.1, m.slate, dm.x, 0.62, dm.z - 0.34, 0.01)
  const legPos: [number, number][] = [
    [dm.x - dm.w / 2 + 0.15, dm.z - dm.d / 2 + 0.13],
    [dm.x - dm.w / 2 + 0.15, dm.z + dm.d / 2 - 0.13],
    [dm.x + dm.w / 2 - 0.15, dm.z - dm.d / 2 + 0.13],
    [dm.x + dm.w / 2 - 0.15, dm.z + dm.d / 2 - 0.13],
  ]
  for (const [lx, lz] of legPos) {
    addCyl(staticG, 0.03, 0.022, 0.61, m.oakDark, lx, 0.415, lz, 12)
    addCyl(staticG, 0.022, 0.019, 0.11, m.bronze, lx, 0.055, lz, 12)
  }

  // tapete de secretária em feltro verde-pinho + teclado mecânico creme/argila + rato + mesa digitalizadora
  addBox(staticG, 1.18, 0.009, 0.46, m.pineFelt, dm.x - 0.04, 0.774, dm.z + 0.18, 0.004)
  addBox(staticG, 0.46, 0.02, 0.15, m.slate, dm.x - 0.1, 0.788, dm.z + 0.2, 0.008)
  addBox(staticG, 0.42, 0.008, 0.12, m.limestone, dm.x - 0.1, 0.799, dm.z + 0.2)
  addBox(staticG, 0.055, 0.01, 0.03, m.clay, dm.x - 0.28, 0.801, dm.z + 0.16)
  addBox(staticG, 0.075, 0.01, 0.03, m.clay, dm.x + 0.06, 0.801, dm.z + 0.21)
  addBox(staticG, 0.065, 0.024, 0.105, m.slate, dm.x + 0.28, 0.789, dm.z + 0.21, 0.014)
  // mesa digitalizadora inclinada à esquerda + caneta de bronze
  addBox(staticG, 0.34, 0.012, 0.24, m.slateSoft, dm.x - 0.74, 0.778, dm.z + 0.17, 0.008)
  addCyl(staticG, 0.007, 0.007, 0.17, m.bronze, dm.x - 0.54, 0.782, dm.z + 0.17, 8).rotation.x = Math.PI / 2
  // caneca de cerâmica em argila sobre base de cortiça
  addCyl(staticG, 0.055, 0.055, 0.008, m.cork, dm.x + 0.64, 0.774, dm.z + 0.22, 14)
  addCyl(staticG, 0.042, 0.037, 0.095, m.clay, dm.x + 0.64, 0.824, dm.z + 0.22, 16)
  // candeeiro arquiteto em bronze
  architectDeskLamp(staticG, m, shadeMat, s.lamps.desk.x, 0.77, s.lamps.desk.z)

  // par de colunas de referência de estúdio (esquerda e direita) em carvalho escuro e frente ardósia
  for (const sx of [-1.06, 1.06]) {
    const sp = new THREE.Group()
    addBox(sp, 0.16, 0.25, 0.18, m.oakDark, 0, 0.145, 0, 0.012)
    addBox(sp, 0.145, 0.23, 0.015, m.slate, 0, 0.145, 0.088, 0.006)
    addCyl(sp, 0.044, 0.044, 0.012, m.bronze, 0, 0.105, 0.094, 16).rotation.x = Math.PI / 2
    addCyl(sp, 0.022, 0.022, 0.012, m.slateSoft, 0, 0.195, 0.094, 14).rotation.x = Math.PI / 2
    addBox(sp, 0.15, 0.02, 0.16, m.bronze, 0, 0.01, 0, 0.004)
    sp.position.set(dm.x + sx, 0.77, dm.z - 0.22)
    sp.rotation.y = sx < 0 ? 0.26 : -0.26
    staticG.add(sp)
  }

  // suporte elevatório em carvalho + braço duplo de bronze + 2 monitores (27" landscape + vertical código/provas)
  addBox(staticG, 1.44, 0.075, 0.26, m.oakDark, dm.x + 0.1, 0.808, dm.z - 0.26, 0.012)
  // coluna do braço duplo
  addCyl(staticG, 0.026, 0.03, 0.44, m.bronze, dm.x + 0.14, 1.04, dm.z - 0.34, 12)
  addBox(staticG, 0.82, 0.026, 0.028, m.bronze, dm.x + 0.18, 1.2, dm.z - 0.32, 0.008)

  const mainTex = mainDisplayTexture()
  const portTex = portraitDisplayTexture()
  textures.push(mainTex, portTex)

  const screenMats: THREE.MeshStandardMaterial[] = []
  s.monitors.forEach((mon, idx) => {
    const frameGroup = new THREE.Group()
    // moldura fina em ardósia mate com traseira discreta em bronze
    addBox(frameGroup, mon.w + 0.036, mon.h + 0.036, 0.028, m.slate, 0, 0, 0, 0.008)
    addBox(frameGroup, mon.w * 0.42, mon.h * 0.22, 0.012, m.bronze, 0, 0, -0.016, 0.004)
    const centerY = idx === 0 ? 1.22 : 1.24
    frameGroup.position.set(mon.x, centerY, mon.z)
    frameGroup.rotation.y = mon.rotY
    staticG.add(frameGroup)

    const sm = new THREE.MeshStandardMaterial({
      color: '#0e1313',
      roughness: 0.24,
      metalness: 0.08,
      emissive: '#ffffff',
      emissiveMap: idx === 0 ? mainTex : portTex,
      emissiveIntensity: 0,
    })
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(mon.w, mon.h), sm)
    scr.position.set(mon.x + Math.sin(mon.rotY) * 0.016, centerY, mon.z + Math.cos(mon.rotY) * 0.016)
    scr.rotation.y = mon.rotY
    dynamicG.add(scr)
    screenMats.push(sm)
  })

  return screenMats
}

function buildCraftZone(g: THREE.Group, m: LocalMats) {
  const s = CLAUDE_STUDIO

  // Estante de arquivo e amostras (Noroeste)
  const sh = s.craftShelf
  const shelf = new THREE.Group()
  for (const dx of [-sh.w / 2 + 0.04, 0, sh.w / 2 - 0.04]) {
    addBox(shelf, 0.045, 1.56, sh.d - 0.04, m.oak, dx, 0.78, 0, 0.008)
  }
  for (let k = 0; k < 5; k++) {
    addBox(shelf, sh.w, 0.034, sh.d, k === 0 || k === 4 ? m.oak : m.limestone, 0, 0.08 + k * 0.36, 0, 0.008)
  }
  // pastas de produção e amostras cromáticas organizadas
  const binderMats = [m.pineFab, m.clay, m.linen, m.oakDark, m.pineLight, m.slateSoft]
  for (let row = 0; row < 3; row++) {
    const baseY = 0.1 + row * 0.36
    for (let i = 0; i < 6; i++) {
      const bm = binderMats[(row * 2 + i) % binderMats.length]
      addBox(shelf, 0.075, 0.24 + (i % 2) * 0.035, 0.32, bm, -0.74 + i * 0.095, baseY + 0.13, 0.02, 0.006)
    }
    // caixa de arquivo em linho + rolos de provas no lado direito
    addBox(shelf, 0.38, 0.18, 0.34, row % 2 ? m.linen : m.pineLight, 0.34, baseY + 0.1, 0.02, 0.01)
    addBox(shelf, 0.08, 0.024, 0.015, m.bronze, 0.34, baseY + 0.12, 0.195)
  }
  // topo da estante: vaso escultural em pedra calcária + pilha de livros de design
  addCyl(shelf, 0.065, 0.09, 0.24, m.potStone, -0.52, 1.65, 0, 14)
  addBox(shelf, 0.36, 0.045, 0.28, m.pineFab, 0.38, 1.56, 0, 0.006)
  addBox(shelf, 0.3, 0.04, 0.24, m.clay, 0.38, 1.603, 0, 0.006)
  shelf.position.set(sh.x, 0, sh.z)
  g.add(shelf)

  // Bancada de provas editoriais e revisão (Oeste)
  const pt = s.proofTable
  const bench = new THREE.Group()
  addBox(bench, pt.w, 0.052, pt.d, m.limestone, 0, 0.78, 0, 0.016)
  addBox(bench, pt.w - 0.1, 0.04, pt.d - 0.16, m.oak, 0, 0.734, 0, 0.01)
  // prateleira inferior para portfólios e papel
  addBox(bench, pt.w - 0.12, 0.032, pt.d - 0.24, m.oak, 0, 0.24, 0, 0.008)
  addBox(bench, 0.56, 0.06, 0.74, m.paper, 0, 0.286, -0.36, 0.005)
  addBox(bench, 0.56, 0.05, 0.68, m.linen, 0, 0.281, 0.42, 0.005)
  for (const dx of [-pt.w / 2 + 0.09, pt.w / 2 - 0.09]) {
    for (const dz of [-pt.d / 2 + 0.12, pt.d / 2 - 0.12]) {
      addBox(bench, 0.05, 0.74, 0.05, m.oakDark, dx, 0.37, dz, 0.008)
    }
  }
  // tapete de corte verde-pinho + provas impressas alinhadas + régua de bronze + paleta de cores
  addBox(bench, 0.54, 0.008, 0.88, m.pineLight, 0.04, 0.81, -0.18, 0.004)
  addBox(bench, 0.32, 0.01, 0.42, m.paper, 0.04, 0.818, -0.34)
  addBox(bench, 0.26, 0.01, 0.34, m.paper, 0.08, 0.822, 0.06)
  addBox(bench, 0.032, 0.006, 0.52, m.bronze, -0.24, 0.814, -0.16)
  // leque de amostras cromáticas na ponta sul da bancada
  const swColors = [m.pineFab, m.clay, m.oak, m.limestone]
  swColors.forEach((sm, i) => {
    const card = addBox(bench, 0.12, 0.008, 0.22, sm, -0.05 + i * 0.06, 0.812 + i * 0.002, 0.66)
    card.rotation.y = -0.18 + i * 0.14
  })
  bench.position.set(pt.x, 0, pt.z)
  g.add(bench)
}

function buildLoungeAndTeaZones(g: THREE.Group, m: LocalMats, shadeMat: THREE.MeshStandardMaterial) {
  const s = CLAUDE_STUDIO

  // 1. Daybed nórdico em lã verde-pinho (Este), virado para o interior (-X)
  const db = s.daybed
  const sofa = new THREE.Group()
  // base em carvalho mel com pernas afuniladas
  addBox(sofa, db.w, 0.1, db.d, m.oak, 0, 0.22, 0, 0.02)
  for (const dx of [-db.w / 2 + 0.1, db.w / 2 - 0.1]) {
    for (const dz of [-db.d / 2 + 0.14, db.d / 2 - 0.14]) {
      addCyl(sofa, 0.026, 0.018, 0.18, m.oakDark, dx, 0.09, dz, 10)
    }
  }
  // colchão / assento em lã verde-pinho
  addBox(sofa, db.w - 0.06, 0.17, db.d - 0.08, m.pineFab, -0.01, 0.355, 0, 0.06)
  // encosto ao longo da parede Este (+X)
  const back = addBox(sofa, 0.2, 0.44, db.d - 0.1, m.pineFab, db.w / 2 - 0.12, 0.62, 0, 0.07)
  back.rotation.z = 0.1
  // dois rolos / almofadas laterais nas pontas + almofada argila + manta linho dobrada
  for (const sz of [-1, 1]) {
    const bolster = addCyl(sofa, 0.1, 0.1, db.w - 0.24, m.linen, -0.04, 0.52, sz * (db.d / 2 - 0.18), 14)
    bolster.rotation.z = Math.PI / 2
  }
  const pillow = addBox(sofa, 0.12, 0.3, 0.38, m.clay, 0.16, 0.57, -0.42, 0.04)
  pillow.rotation.z = 0.22
  addBox(sofa, 0.36, 0.055, 0.48, m.linen, -0.12, 0.465, 0.56, 0.02)
  sofa.position.set(db.x, 0, db.z)
  g.add(sofa)

  // Mesa lateral canelada em carvalho + tampo redondo em pedra calcária
  const st = s.sideTable
  addCyl(g, st.w / 2, st.w / 2, 0.044, m.limestone, st.x, 0.48, st.z, 24)
  addCyl(g, 0.12, 0.14, 0.44, m.oak, st.x, 0.24, st.z, 14)
  addCyl(g, 0.2, 0.22, 0.025, m.oakDark, st.x, 0.013, st.z, 18)
  addBox(g, 0.22, 0.026, 0.28, m.clay, st.x - 0.05, 0.515, st.z - 0.04, 0.005)
  addCyl(g, 0.036, 0.032, 0.07, m.potStone, st.x + 0.13, 0.537, st.z + 0.08, 12)

  // Candeeiro de pé em arco de bronze (Sudeste do daybed)
  domeFloorLamp(g, m, shadeMat, s.lamps.floor.x, s.lamps.floor.z)

  // 2. Estação de café pour-over / chá artesanal (Nordeste) + prateleiras flutuantes
  const tb = s.teaBar
  const bar = new THREE.Group()
  addBox(bar, tb.w, 0.66, tb.d, m.oak, 0, 0.46, 0, 0.016)
  addBox(bar, tb.w + 0.04, 0.046, tb.d + 0.04, m.limestone, 0, 0.813, 0, 0.012)
  for (const dx of [-tb.w / 2 + 0.14, tb.w / 2 - 0.14]) {
    for (const dz of [-tb.d / 2 + 0.1, tb.d / 2 - 0.1]) {
      addCyl(bar, 0.024, 0.018, 0.14, m.oakDark, dx, 0.07, dz, 10)
    }
  }
  for (const px of [-0.42, 0.42]) addBox(bar, 0.028, 0.18, 0.024, m.bronze, px, 0.5, tb.d / 2 + 0.012, 0.005)
  // chaleira pescoço-de-ganso preta mate + jarro de vidro V60 + lata de bronze + 2 canecas de argila
  addCyl(bar, 0.075, 0.092, 0.17, m.slate, -0.48, 0.92, -0.02, 16)
  addCyl(bar, 0.012, 0.012, 0.14, m.slate, -0.37, 0.94, -0.02, 8).rotation.z = -0.62
  addCyl(bar, 0.068, 0.082, 0.14, m.carafeGlass, -0.06, 0.905, 0.02, 16).castShadow = false
  addCyl(bar, 0.076, 0.026, 0.09, m.clay, -0.06, 1.01, 0.02, 14)
  addCyl(bar, 0.062, 0.062, 0.16, m.bronze, 0.28, 0.916, -0.04, 14)
  addCyl(bar, 0.036, 0.032, 0.075, m.clay, 0.54, 0.873, 0.06, 12)
  addCyl(bar, 0.036, 0.032, 0.075, m.potPine, 0.66, 0.873, -0.04, 12)
  bar.position.set(tb.x, 0, tb.z)
  g.add(bar)

  // prateleiras flutuantes acima da estação de café
  const fs = s.shelves
  for (const sy of [1.24, 1.62]) {
    addBox(g, fs.w, 0.04, fs.d, m.oak, fs.x, sy, fs.z, 0.008)
  }
  addBox(g, 0.28, 0.04, 0.18, m.pineFab, fs.x - 0.34, 1.28, fs.z + 0.01)
  addBox(g, 0.24, 0.036, 0.16, m.linen, fs.x - 0.34, 1.318, fs.z + 0.01)
  addCyl(g, 0.045, 0.068, 0.15, m.clay, fs.x + 0.32, 1.335, fs.z + 0.01, 14)
  miniPlant(g, m, fs.x - 0.26, 1.64, fs.z + 0.01, m.potStone)
  addBox(g, 0.055, 0.18, 0.16, m.oakDark, fs.x + 0.18, 1.73, fs.z + 0.01)
  addBox(g, 0.055, 0.16, 0.16, m.pineLight, fs.x + 0.25, 1.72, fs.z + 0.01)
  addBox(g, 0.055, 0.19, 0.16, m.clay, fs.x + 0.32, 1.735, fs.z + 0.01)

  // 3. Consola baixa de entrada (Sudoeste) com cestos tecidos
  const ec = s.entryConsole
  const con = new THREE.Group()
  addBox(con, ec.w, 0.046, ec.d, m.oak, 0, 0.52, 0, 0.014)
  addBox(con, ec.w - 0.08, 0.036, ec.d - 0.06, m.oak, 0, 0.14, 0, 0.008)
  for (const dx of [-ec.w / 2 + 0.08, ec.w / 2 - 0.08]) {
    for (const dz of [-ec.d / 2 + 0.08, ec.d / 2 - 0.08]) {
      addCyl(con, 0.022, 0.017, 0.5, m.oakDark, dx, 0.25, dz, 10)
    }
  }
  addBox(con, 0.56, 0.26, 0.34, m.basket, -0.36, 0.29, 0, 0.03)
  addBox(con, 0.56, 0.26, 0.34, m.basket, 0.36, 0.29, 0, 0.03)
  // portfólio de linho + tabuleiro cerâmico no tampo
  addBox(con, 0.44, 0.028, 0.3, m.pineFab, -0.34, 0.557, 0, 0.006)
  addBox(con, 0.28, 0.02, 0.2, m.limestone, 0.38, 0.553, 0, 0.01)
  con.position.set(ec.x, 0, ec.z)
  g.add(con)
}

/* ---------------- cadeira de estúdio do Claude (rola com o avatar) ---------------- */

export function claudeChair() {
  const g = new THREE.Group()
  const oak = new THREE.MeshStandardMaterial({ color: P.oak, roughness: 0.52 })
  const pine = new THREE.MeshStandardMaterial({ color: P.pine, roughness: 0.9 })
  const bronze = new THREE.MeshStandardMaterial({ color: P.bronze, roughness: 0.34, metalness: 0.65 })
  const caster = new THREE.MeshStandardMaterial({ color: P.slate, roughness: 0.55 })

  // base de 5 pés em bronze escovado com rodízios
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = addBox(g, 0.044, 0.03, 0.29, bronze, Math.sin(a) * 0.145, 0.068, Math.cos(a) * 0.145, 0.008)
    leg.rotation.y = a
    addCyl(g, 0.026, 0.026, 0.032, caster, Math.sin(a) * 0.28, 0.028, Math.cos(a) * 0.28, 10).rotation.z = Math.PI / 2
  }
  addCyl(g, 0.028, 0.03, 0.32, bronze, 0, 0.24, 0, 12)
  // assento estofado em lã verde-pinho com base em carvalho curvado
  addBox(g, 0.54, 0.04, 0.5, oak, 0, 0.425, 0, 0.018)
  addBox(g, 0.52, 0.09, 0.48, pine, 0, 0.475, 0, 0.036)
  // costas em concha de carvalho + almofada verde-pinho
  const shell = addBox(g, 0.52, 0.52, 0.04, oak, 0, 0.8, -0.26, 0.018)
  shell.rotation.x = -0.1
  const pad = addBox(g, 0.48, 0.48, 0.065, pine, 0, 0.8, -0.22, 0.03)
  pad.rotation.x = -0.1
  addBox(g, 0.055, 0.32, 0.036, bronze, 0, 0.56, -0.25, 0.008)
  // apoios de braços em bronze e carvalho mel
  for (const s of [-1, 1]) {
    addCyl(g, 0.016, 0.016, 0.19, bronze, s * 0.27, 0.56, 0.04, 10)
    addBox(g, 0.055, 0.034, 0.34, oak, s * 0.27, 0.67, -0.02, 0.014)
  }
  return g
}

/* ---------------- montagem completa ---------------- */

export function claudeRoom(lampShade: THREE.MeshStandardMaterial) {
  const textures: THREE.Texture[] = []
  const m = createLocalMaterials(textures)
  const staticGroup = new THREE.Group()
  const dynamicGroup = new THREE.Group()

  const screens = buildWorkZone(staticGroup, dynamicGroup, m, lampShade, textures)
  buildCraftZone(staticGroup, m)
  buildLoungeAndTeaZones(staticGroup, m, lampShade)
  for (const r of CLAUDE_RUGS) staticGroup.add(rugMesh(r, textures))
  for (const p of CLAUDE_PLANTS) staticGroup.add(plant(p, m))
  for (const a of CLAUDE_ART) staticGroup.add(artMesh(a, m, textures))

  return { staticGroup, dynamicGroup, screens, textures }
}
