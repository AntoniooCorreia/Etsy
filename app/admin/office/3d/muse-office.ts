import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MUSE_PLANTS, MUSE_RUGS, MUSE_STUDIO, type PlantSpec, type RugSpec } from '../layout-map'
import { fmtEur, fmtNum } from '../helpers'
import type { OfficeData } from '../types'
import { fabric, woodPanel } from './textures'

/**
 * Escritório de sonho do Muse ("Gestão"), ao centímetro e sem lixo visual:
 *  - Secretária em L de nogueira escura fumada com pés pretos mate, gestão de cabos oculta
 *  - 2 monitores ultrawide 21:9 em braço duplo + MacBook Pro prateado na asa direita
 *  - Cadeira ergonómica preta (rola com o avatar)
 *  - Luz quente 2700K (sanca no ripado, luz de galeria no quadro, candeeiro de secretária e de pé)
 *  - Quadro de giz de KPIs ao vivo na parede norte (desimpedido e clicável)
 *  - Janela panorâmica de Lisboa (5,20 m, peitoril lioz, vista Tejo / Ponte 25 de Abril sincronizada com a luz de Lisboa)
 *  - Sofá em lã antracite sob a janela, mesa de apoio, estação de café de especialidade e 3 plantas esculturais.
 */

const P = MUSE_STUDIO.palette

type LocalMats = {
  walnutDark: THREE.MeshStandardMaterial
  walnutDeep: THREE.MeshStandardMaterial
  matteBlack: THREE.MeshStandardMaterial
  steelDark: THREE.MeshStandardMaterial
  steelChrome: THREE.MeshStandardMaterial
  charcoalFab: THREE.MeshStandardMaterial
  graphiteMesh: THREE.MeshStandardMaterial
  cognac: THREE.MeshStandardMaterial
  ochre: THREE.MeshStandardMaterial
  lioz: THREE.MeshStandardMaterial
  plaster: THREE.MeshStandardMaterial
  brass: THREE.MeshStandardMaterial
  silver: THREE.MeshStandardMaterial
  porcelain: THREE.MeshStandardMaterial
  feltDark: THREE.MeshStandardMaterial
  amberEmissive: THREE.MeshStandardMaterial
  amberLed: THREE.MeshStandardMaterial
  soil: THREE.MeshStandardMaterial
  potDark: THREE.MeshStandardMaterial
  potEarth: THREE.MeshStandardMaterial
  chalkWhite: THREE.MeshStandardMaterial
  chalkYellow: THREE.MeshStandardMaterial
  glassDark: THREE.MeshPhysicalMaterial
}

function createLocalMaterials(textures: THREE.Texture[]): LocalMats {
  const darkWood = woodPanel(P.walnutDark, 256)
  const sofaTex = fabric(P.charcoal, 128)
  textures.push(darkWood.map, darkWood.normal, sofaTex.map, sofaTex.normal)
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...p })
  return {
    walnutDark: std({ map: darkWood.map, normalMap: darkWood.normal, roughness: 0.44, metalness: 0.04 }),
    walnutDeep: std({ color: P.walnutDeep, roughness: 0.56, metalness: 0.04 }),
    matteBlack: std({ color: P.matteBlack, roughness: 0.36, metalness: 0.65 }),
    steelDark: std({ color: '#24272c', roughness: 0.32, metalness: 0.78 }),
    steelChrome: std({ color: '#cfd3d8', roughness: 0.18, metalness: 0.92 }),
    charcoalFab: std({ map: sofaTex.map, normalMap: sofaTex.normal, roughness: 0.94 }),
    graphiteMesh: std({ color: '#222428', roughness: 0.82, metalness: 0.05 }),
    cognac: std({ color: P.cognac, roughness: 0.92 }),
    ochre: std({ color: '#b5814b', roughness: 0.92 }),
    lioz: std({ color: P.lioz, roughness: 0.64 }),
    plaster: std({ color: P.plasterWarm, roughness: 0.9 }),
    brass: std({ color: P.brassWarm, roughness: 0.3, metalness: 0.68 }),
    silver: std({ color: P.silver, roughness: 0.28, metalness: 0.85 }),
    porcelain: std({ color: '#f6f3ec', roughness: 0.24 }),
    feltDark: std({ color: '#202225', roughness: 0.96 }),
    amberEmissive: std({ color: '#ffe5bd', emissive: '#ffad4d', emissiveIntensity: 0.85, roughness: 0.35 }),
    amberLed: std({ color: '#ffbd59', emissive: '#ff9d2e', emissiveIntensity: 1.1, roughness: 0.3 }),
    soil: std({ color: '#38291e', roughness: 1 }),
    potDark: std({ color: '#27292d', roughness: 0.72 }),
    potEarth: std({ color: '#3d3631', roughness: 0.78 }),
    chalkWhite: std({ color: '#f4f0e4', roughness: 0.95 }),
    chalkYellow: std({ color: '#ebd078', roughness: 0.95 }),
    glassDark: new THREE.MeshPhysicalMaterial({ color: '#2b241d', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.55 }),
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

/* ---------------- texturas dos ecrãs (2 ultrawides + MacBook) ---------------- */

function ultrawideTexture(side: 'left' | 'right'): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 216
  const c = cv.getContext('2d')!
  c.fillStyle = '#0e1318'
  c.fillRect(0, 0, 512, 216)
  // barra superior minimalista
  c.fillStyle = '#151c23'
  c.fillRect(0, 0, 512, 18)
  for (let i = 0; i < 3; i++) {
    c.fillStyle = ['#d96459', '#e5b95c', '#58a67d'][i]
    c.beginPath()
    c.arc(12 + i * 10, 9, 2.8, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = '#8fa3b0'
  c.font = '600 9px system-ui, sans-serif'
  c.fillText(side === 'left' ? 'MUSE · GESTÃO & APROVAÇÕES' : 'ANTONIO LAB · TELEMETRIA ETSY', 48, 12)

  if (side === 'left') {
    // painel esquerdo: barra lateral + cartões de métricas + fila de aprovações limpa
    c.fillStyle = '#121920'
    c.fillRect(0, 18, 84, 198)
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i === 1 ? '#223843' : '#19222b'
      c.fillRect(10, 30 + i * 24, 64, 14)
      c.fillStyle = i === 1 ? '#e8c468' : '#586a78'
      c.fillRect(16, 35 + i * 24, 34 + (i % 3) * 8, 4)
    }
    const cardColors = ['#58a67d', '#e8c468', '#68b0c4']
    for (let i = 0; i < 3; i++) {
      const cx = 98 + i * 134
      c.fillStyle = '#151e26'
      c.fillRect(cx, 28, 122, 52)
      c.fillStyle = '#6f8494'
      c.fillRect(cx + 10, 38, 48, 4)
      c.fillStyle = '#f2f0ea'
      c.fillRect(cx + 10, 50, 68, 10)
      c.fillStyle = cardColors[i]
      c.fillRect(cx + 10, 68, 42 + i * 16, 4)
    }
    // tabela de decisões
    c.fillStyle = '#141c24'
    c.fillRect(98, 92, 390, 112)
    for (let i = 0; i < 5; i++) {
      const y = 104 + i * 20
      c.fillStyle = i % 2 ? '#18222c' : '#141c24'
      c.fillRect(104, y - 4, 378, 16)
      c.fillStyle = ['#58a67d', '#e8c468', '#58a67d', '#68b0c4', '#58a67d'][i]
      c.fillRect(112, y, 10, 8)
      c.fillStyle = '#cfd8df'
      c.fillRect(130, y + 2, 120 + (i % 3) * 35, 4)
      c.fillStyle = '#6d8290'
      c.fillRect(360, y + 2, 68, 4)
      c.fillStyle = '#e8c468'
      c.fillRect(442, y + 2, 28, 4)
    }
  } else {
    // painel direito: curva de receita + barras de conversão + resumo operacional
    c.fillStyle = '#141d25'
    c.fillRect(14, 28, 304, 174)
    // grelha subtil
    c.strokeStyle = 'rgba(255,255,255,0.06)'
    c.lineWidth = 1
    for (let y = 52; y <= 180; y += 32) {
      c.beginPath()
      c.moveTo(26, y)
      c.lineTo(306, y)
      c.stroke()
    }
    // barras suaves de volume
    for (let i = 0; i < 12; i++) {
      const bh = 26 + ((i * 29 + 17) % 72)
      c.fillStyle = i >= 10 ? 'rgba(232,196,104,0.45)' : 'rgba(94,166,158,0.34)'
      c.fillRect(30 + i * 22, 184 - bh, 14, bh)
    }
    // curva de tendência dourada
    c.strokeStyle = '#e8c468'
    c.lineWidth = 2.5
    c.beginPath()
    const pts = [152, 144, 148, 130, 122, 128, 106, 98, 102, 82, 74, 62]
    pts.forEach((py, i) => {
      const px = 37 + i * 22
      if (i === 0) c.moveTo(px, py)
      else c.lineTo(px, py)
    })
    c.stroke()
    // coluna direita: prioridades & estado da equipa
    c.fillStyle = '#141d25'
    c.fillRect(330, 28, 168, 174)
    for (let i = 0; i < 4; i++) {
      const y = 40 + i * 39
      c.fillStyle = '#1c2732'
      c.fillRect(340, y, 148, 30)
      c.fillStyle = ['#e8c468', '#58a67d', '#68b0c4', '#c9885b'][i]
      c.fillRect(348, y + 8, 6, 14)
      c.fillStyle = '#e4e8ec'
      c.fillRect(362, y + 9, 86 - i * 8, 4)
      c.fillStyle = '#6f8594'
      c.fillRect(362, y + 18, 60 + i * 6, 3.5)
    }
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function macbookTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 160
  const c = cv.getContext('2d')!
  c.fillStyle = '#12151a'
  c.fillRect(0, 0, 256, 160)
  c.fillStyle = '#1c2028'
  c.fillRect(0, 0, 256, 16)
  c.fillStyle = '#e8c468'
  c.fillRect(14, 28, 96, 6)
  for (let i = 0; i < 7; i++) {
    c.fillStyle = i % 3 === 0 ? '#68b0c4' : '#9ca9b5'
    c.fillRect(14, 44 + i * 14, 110 + ((i * 37) % 105), 4)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/* ---------------- tapetes tecidos minimalistas ---------------- */

function museRugMesh(spec: RugSpec, textures: THREE.Texture[]) {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 256
  const c = cv.getContext('2d')!
  c.fillStyle = spec.base
  c.fillRect(0, 0, 256, 256)
  // trama subtil de lã natural
  c.fillStyle = 'rgba(42, 34, 28, 0.045)'
  for (let y = 0; y < 256; y += 4) c.fillRect(0, y, 256, 1.5)
  c.fillStyle = 'rgba(255, 252, 245, 0.055)'
  for (let x = 0; x < 256; x += 6) c.fillRect(x, 0, 1.5, 256)

  // moldura arquitetónica fina (sem ruído visual)
  c.strokeStyle = spec.trim
  c.lineWidth = 4
  c.strokeRect(14, 14, 228, 228)
  c.strokeStyle = spec.accent
  c.lineWidth = 2
  c.strokeRect(24, 24, 208, 208)

  if (spec.pattern === 'lisbon-line') {
    // duas linhas arquitetónicas limpas inspiradas nos frisos pombalinos
    c.fillStyle = spec.trim
    c.fillRect(36, 48, 184, 3)
    c.fillRect(36, 205, 184, 3)
    c.fillStyle = spec.accent
    c.fillRect(36, 56, 110, 2)
    c.fillRect(110, 198, 110, 2)
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(spec.w, 0.018, spec.d), mat)
  mesh.position.set(spec.x, 0.01, spec.z)
  mesh.receiveShadow = true
  return mesh
}

/* ---------------- plantas esculturais ---------------- */

function musePlant(spec: PlantSpec, m: LocalMats) {
  const g = new THREE.Group()
  const potMat = spec.pot === '#3b3530' ? m.potEarth : m.potDark
  const leafDark = new THREE.MeshStandardMaterial({ color: '#34543c', roughness: 0.68, side: THREE.DoubleSide })
  const leafMid = new THREE.MeshStandardMaterial({ color: '#476e4d', roughness: 0.65, side: THREE.DoubleSide })
  const leafLight = new THREE.MeshStandardMaterial({ color: '#608660', roughness: 0.68, side: THREE.DoubleSide })

  if (spec.kind === 'tall') {
    // Oliveira / Ficus escultural em vaso arquitetónico antracite
    addCyl(g, 0.25, 0.2, 0.48, potMat, 0, 0.24, 0, 18)
    addCyl(g, 0.265, 0.25, 0.04, potMat, 0, 0.47, 0, 18)
    addCyl(g, 0.22, 0.22, 0.02, m.soil, 0, 0.48, 0, 14)
    const trunk = addCyl(g, 0.032, 0.046, 0.92, m.walnutDeep, 0, 0.9, 0, 10)
    trunk.rotation.z = 0.05
    const b1 = addCyl(g, 0.02, 0.028, 0.44, m.walnutDeep, 0.12, 1.15, 0.06, 8)
    b1.rotation.z = -0.52
    const b2 = addCyl(g, 0.018, 0.025, 0.36, m.walnutDeep, -0.1, 1.24, -0.06, 8)
    b2.rotation.z = 0.48
    const crowns: [number, number, number, number, THREE.Material][] = [
      [0, 1.54, 0, 0.34, leafMid],
      [0.24, 1.38, 0.08, 0.26, leafLight],
      [-0.22, 1.44, -0.08, 0.25, leafDark],
      [0.06, 1.72, -0.05, 0.22, leafLight],
      [-0.08, 1.5, 0.18, 0.22, leafMid],
    ]
    for (const [px, py, pz, r, lmat] of crowns) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), lmat)
      puff.position.set(px, py, pz)
      puff.scale.set(1.12, 0.84, 1.06)
      puff.castShadow = puff.receiveShadow = true
      g.add(puff)
    }
  } else {
    // Monstera / Ficus de porte médio em vaso cerâmico escuro
    addCyl(g, 0.22, 0.18, 0.36, potMat, 0, 0.18, 0, 18)
    addCyl(g, 0.235, 0.22, 0.035, potMat, 0, 0.35, 0, 18)
    addCyl(g, 0.19, 0.19, 0.02, m.soil, 0, 0.36, 0, 14)
    const leafGeo = new THREE.SphereGeometry(1, 10, 6)
    const count = 14
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 2) * 0.22
      const pivot = new THREE.Group()
      pivot.position.y = 0.37
      pivot.rotation.y = a
      const stem = new THREE.Group()
      stem.rotation.x = 0.28 + (i % 3) * 0.24
      pivot.add(stem)
      const len = 0.36 + (i % 4) * 0.08
      const leaf = new THREE.Mesh(leafGeo, i % 3 === 0 ? leafDark : i % 3 === 1 ? leafMid : leafLight)
      leaf.scale.set(0.085, len / 2, 0.014)
      leaf.position.y = len / 2
      leaf.castShadow = true
      stem.add(leaf)
      g.add(pivot)
    }
  }
  g.position.set(spec.x, 0, spec.z)
  return g
}

/* ---------------- quadro de giz KPIs (ao vivo) ---------------- */

function buildChalkboard(staticGroup: THREE.Group, dynamicGroup: THREE.Group, m: LocalMats, textures: THREE.Texture[]) {
  const cb = MUSE_STUDIO.chalkboard
  const cy = (cb.bottomY + cb.topY) / 2
  const h = cb.topY - cb.bottomY
  const frameT = 0.055

  // moldura em nogueira escura fumada (4 réguas limpas)
  addBox(staticGroup, cb.w + frameT * 2, frameT, 0.06, m.walnutDark, cb.x, cb.topY + frameT / 2, cb.z + 0.01, 0.008)
  addBox(staticGroup, cb.w + frameT * 2, frameT, 0.06, m.walnutDark, cb.x, cb.bottomY - frameT / 2, cb.z + 0.01, 0.008)
  addBox(staticGroup, frameT, h, 0.06, m.walnutDark, cb.x - cb.w / 2 - frameT / 2, cy, cb.z + 0.01, 0.008)
  addBox(staticGroup, frameT, h, 0.06, m.walnutDark, cb.x + cb.w / 2 + frameT / 2, cy, cb.z + 0.01, 0.008)
  // régua pousa-giz + paus de giz + apagador minimalista
  addBox(staticGroup, cb.w + frameT * 2, 0.028, 0.095, m.walnutDeep, cb.x, cb.bottomY - frameT - 0.005, cb.z + 0.05, 0.006)
  addCyl(staticGroup, 0.007, 0.007, 0.08, m.chalkWhite, cb.x - 0.55, cb.bottomY - frameT + 0.015, cb.z + 0.072, 8).rotation.z = Math.PI / 2
  addCyl(staticGroup, 0.007, 0.007, 0.075, m.chalkYellow, cb.x - 0.43, cb.bottomY - frameT + 0.015, cb.z + 0.074, 8).rotation.z = Math.PI / 2
  addBox(staticGroup, 0.13, 0.032, 0.045, m.walnutDark, cb.x + 0.72, cb.bottomY - frameT + 0.025, cb.z + 0.072, 0.005)
  // luz de galeria quente em latão escovado por cima do quadro
  for (const sx of [-0.45, 0.45]) {
    addBox(staticGroup, 0.025, 0.025, 0.14, m.brass, cb.x + sx, cb.topY + 0.085, cb.z + 0.06)
  }
  addCyl(staticGroup, 0.016, 0.016, 1.32, m.brass, cb.x, cb.topY + 0.085, cb.z + 0.13, 12).rotation.z = Math.PI / 2
  addBox(staticGroup, 1.24, 0.012, 0.016, m.amberEmissive, cb.x, cb.topY + 0.072, cb.z + 0.13)

  // superfície dinâmica do quadro de giz (fora do mergeStatic para poder redesenhar e receber cliques)
  const cv = document.createElement('canvas')
  cv.width = 1024
  cv.height = 520
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  textures.push(tex)
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(cb.w, h),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  )
  mesh.position.set(cb.x, cy, cb.z + 0.036)
  mesh.userData.board = true
  mesh.userData.museChalkboard = true
  dynamicGroup.add(mesh)

  const draw = (k: OfficeData['kpis']) => {
    const c = cv.getContext('2d')!
    const W = cv.width
    const H = cv.height
    const grad = c.createLinearGradient(0, 0, W, H)
    grad.addColorStop(0, '#182422')
    grad.addColorStop(0.55, '#131e1c')
    grad.addColorStop(1, '#101817')
    c.fillStyle = grad
    c.fillRect(0, 0, W, H)

    // textura subtil de pó de giz apagado (determinística)
    c.fillStyle = 'rgba(244, 240, 228, 0.022)'
    for (let i = 0; i < 48; i++) {
      const rx = ((i * 197) % (W - 80)) + 40
      const ry = ((i * 131) % (H - 60)) + 30
      c.beginPath()
      c.ellipse(rx, ry, 54 + (i % 5) * 16, 18 + (i % 4) * 7, (i % 6) * 0.22, 0, Math.PI * 2)
      c.fill()
    }
    // halo quente vindo da luz de galeria no topo
    const glow = c.createRadialGradient(W * 0.5, 0, 20, W * 0.5, 20, W * 0.62)
    glow.addColorStop(0, 'rgba(255, 214, 150, 0.14)')
    glow.addColorStop(1, 'rgba(255, 214, 150, 0)')
    c.fillStyle = glow
    c.fillRect(0, 0, W, H)

    // cabeçalho em giz
    c.fillStyle = '#ebd078'
    c.font = '700 34px "Trebuchet MS", system-ui, sans-serif'
    c.fillText('MUSE · QUADRO DE KPIs', 44, 62)
    c.fillStyle = 'rgba(235, 208, 120, 0.45)'
    c.fillRect(44, 78, W - 88, 2.5)

    // linha de data/hora Lisboa no canto superior direito
    if (k?.syncedAt) {
      const stamp = new Date(k.syncedAt).toLocaleString('pt-PT', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Lisbon',
      })
      c.fillStyle = '#a4bab5'
      c.font = '600 22px system-ui, sans-serif'
      c.textAlign = 'right'
      c.fillText(`Etsy · ${stamp}`, W - 44, 60)
      c.textAlign = 'left'
    }

    // 4 blocos principais em giz branco
    const cells: [string, string, string][] = k
      ? [
          ['RECEITA 30D', fmtEur(k.revenue30), '#f6f2e8'],
          ['VENDAS 30D', fmtNum(k.sales30), '#f6f2e8'],
          ['VIEWS 7D', fmtNum(k.views7), '#d9ebe6'],
          ['ANÚNCIOS ATIVOS', fmtNum(k.active), '#ebd078'],
        ]
      : [
          ['KPIs DA LOJA', 'sem dados', '#a4bab5'],
          ['ESTADO', 'a aguardar Etsy', '#a4bab5'],
        ]

    cells.forEach(([label, val, col], i) => {
      const colIdx = i % 2
      const rowIdx = Math.floor(i / 2)
      const x = 48 + colIdx * 345
      const y = 148 + rowIdx * 155
      c.fillStyle = '#99b3ad'
      c.font = '700 22px system-ui, sans-serif'
      c.fillText(label, x, y)
      c.fillStyle = col
      c.font = '800 64px "Trebuchet MS", system-ui, sans-serif'
      c.fillText(val, x, y + 68)
      // sublinhado subtil em giz
      c.strokeStyle = 'rgba(244, 240, 228, 0.16)'
      c.lineWidth = 2
      c.beginPath()
      c.moveTo(x, y + 86)
      c.lineTo(x + 280, y + 86)
      c.stroke()
    })

    // coluna direita: favoritos + gráfico minimalista a giz
    const gx = 748
    c.strokeStyle = 'rgba(244, 240, 228, 0.18)'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(gx - 26, 112)
    c.lineTo(gx - 26, H - 44)
    c.stroke()

    c.fillStyle = '#99b3ad'
    c.font = '700 20px system-ui, sans-serif'
    c.fillText('FAVORITOS 7D', gx, 148)
    c.fillStyle = '#f6f2e8'
    c.font = '800 48px "Trebuchet MS", system-ui, sans-serif'
    c.fillText(k ? fmtNum(k.favs7) : '—', gx, 204)

    // mini barras em giz
    c.fillStyle = '#99b3ad'
    c.font = '700 18px system-ui, sans-serif'
    c.fillText('RITMO SEMANAL', gx, 276)
    const bars = [0.42, 0.58, 0.52, 0.74, 0.68, 0.92]
    bars.forEach((v, i) => {
      const bx = gx + i * 38
      const bh = Math.round(v * 116)
      c.fillStyle = i === bars.length - 1 ? 'rgba(235, 208, 120, 0.85)' : 'rgba(244, 240, 228, 0.45)'
      c.fillRect(bx, 424 - bh, 24, bh)
    })
    c.strokeStyle = 'rgba(244, 240, 228, 0.45)'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(gx - 4, 426)
    c.lineTo(gx + 228, 426)
    c.stroke()

    c.fillStyle = 'rgba(164, 186, 181, 0.7)'
    c.font = '600 18px system-ui, sans-serif'
    c.fillText('Clicar para abrir o quadro completo', 48, H - 28)

    tex.needsUpdate = true
  }

  return { draw, mesh }
}

/* ---------------- janela panorâmica de Lisboa ---------------- */

function buildLisbonWindow(staticGroup: THREE.Group, dynamicGroup: THREE.Group, m: LocalMats, glassMat: THREE.Material, textures: THREE.Texture[]) {
  const win = MUSE_STUDIO.lisbonWindow
  const h = win.topY - win.sillY
  const cy = (win.sillY + win.topY) / 2
  const z0 = win.z - win.d / 2
  const wx = -12.0

  // peitoril profundo em pedra lioz (sobressai ligeiramente para dentro)
  addBox(staticGroup, 0.24, 0.048, win.d + 0.14, m.lioz, wx + 0.05, win.sillY - 0.01, win.z, 0.008)
  // caixilho fino em ferro/aço preto mate (4 vãos panorâmicos + travessa superior)
  const frameD = 0.048
  addBox(staticGroup, 0.08, frameD, win.d + 0.02, m.matteBlack, wx, win.sillY + frameD / 2, win.z)
  addBox(staticGroup, 0.08, frameD, win.d + 0.02, m.matteBlack, wx, win.topY - frameD / 2, win.z)
  for (let i = 0; i <= 4; i++) {
    const mz = z0 + (win.d * i) / 4
    addBox(staticGroup, 0.065, h, i === 0 || i === 4 ? 0.05 : 0.028, m.matteBlack, wx, cy, mz)
  }
  // travessa superior fina estilo atelier lisboeta
  addBox(staticGroup, 0.05, 0.026, win.d, m.matteBlack, wx, win.topY - 0.3, win.z)

  // vidro arquitetónico transparente
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.012, h - 0.06, win.d - 0.06), glassMat)
  glass.position.set(wx - 0.01, cy, win.z)
  glass.castShadow = false
  staticGroup.add(glass)

  // vista panorâmica de Lisboa (canvas dinâmico sincronizado com daylight)
  // posicionada dentro do vão da parede (-12,06 .. -11,94) para zero frestas em qualquer ângulo
  const cv = document.createElement('canvas')
  cv.width = 1024
  cv.height = 256
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  textures.push(tex)
  const vistaMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(win.d, h),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  )
  vistaMesh.rotation.y = Math.PI / 2
  vistaMesh.position.set(wx - 0.052, cy, win.z)
  vistaMesh.userData.board = true
  dynamicGroup.add(vistaMesh)

  // fundo exterior acabado rente à face externa da parede oeste
  addBox(staticGroup, 0.016, h + 0.04, win.d + 0.04, m.plaster, wx - 0.064, cy, win.z)

  // mancha dourada de luz natural de Lisboa sobre o soalho de nogueira (só visível de dia)
  const washCv = document.createElement('canvas')
  washCv.width = 256
  washCv.height = 256
  const wc = washCv.getContext('2d')!
  const wg = wc.createLinearGradient(0, 0, 256, 0)
  wg.addColorStop(0, 'rgba(255, 226, 174, 0.92)')
  wg.addColorStop(0.55, 'rgba(255, 216, 152, 0.38)')
  wg.addColorStop(1, 'rgba(255, 210, 140, 0)')
  wc.fillStyle = wg
  wc.fillRect(0, 0, 256, 256)
  // sombras suaves dos 3 montantes da janela projetadas no chão
  wc.fillStyle = 'rgba(40, 28, 18, 0.25)'
  for (const frac of [0.25, 0.5, 0.75]) wc.fillRect(0, Math.round(256 * frac) - 2, 256, 4)
  const washTex = new THREE.CanvasTexture(washCv)
  washTex.colorSpace = THREE.SRGBColorSpace
  textures.push(washTex)
  const sunWashMat = new THREE.MeshBasicMaterial({
    map: washTex,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  })
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(2.15, win.d - 0.16), sunWashMat)
  wash.rotation.x = -Math.PI / 2
  wash.position.set(-10.82, 0.019, win.z)
  wash.userData.board = true
  dynamicGroup.add(wash)

  let lastKey = ''
  const drawLisbon = (light: number) => {
    // quantiza a 2% para evitar redesenhar à toa
    const q = Math.round(Math.max(0, Math.min(1, light)) * 50)
    const key = String(q)
    if (key === lastKey) return
    lastKey = key
    const k = q / 50
    const dusk = Math.sin(k * Math.PI) // pico no nascer/pôr do sol (k ≈ 0.5)
    const night = 1 - k
    const c = cv.getContext('2d')!
    const W = cv.width
    const H = cv.height

    type Rgb = [number, number, number]
    const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ]
    const rgbStr = (col: Rgb) => `rgb(${col[0]}, ${col[1]}, ${col[2]})`
    const lerpRgb = (a: Rgb, b: Rgb, t: number) => rgbStr(mixRgb(a, b, t))

    // 1. Céu de Lisboa (azul atlântico luminoso / pôr do sol dourado / noite índigo)
    const sky = c.createLinearGradient(0, 0, 0, H * 0.62)
    const topDay: Rgb = [92, 152, 214]
    const topNight: Rgb = [17, 25, 48]
    const midDay: Rgb = [164, 206, 236]
    const midDusk: Rgb = [232, 152, 102]
    const midNight: Rgb = [31, 43, 74]
    const horDay: Rgb = [245, 229, 198]
    const horDusk: Rgb = [248, 178, 112]
    const horNight: Rgb = [52, 58, 86]

    const midBase = mixRgb(midNight, midDay, k)
    const horBase = mixRgb(horNight, horDay, k)
    sky.addColorStop(0, lerpRgb(topNight, topDay, k))
    sky.addColorStop(0.58, dusk > 0.35 ? lerpRgb(midBase, midDusk, dusk * 0.72) : rgbStr(midBase))
    sky.addColorStop(1, dusk > 0.2 ? lerpRgb(horBase, horDusk, dusk * 0.85) : rgbStr(horBase))
    c.fillStyle = sky
    c.fillRect(0, 0, W, H * 0.64)

    // estrelas discretas à noite
    if (night > 0.55) {
      c.fillStyle = `rgba(246, 244, 234, ${(night - 0.55) * 1.4})`
      for (let i = 0; i < 36; i++) {
        c.fillRect((i * 173 + 29) % W, (i * 59 + 11) % Math.round(H * 0.42), i % 3 === 0 ? 2 : 1.5, i % 3 === 0 ? 2 : 1.5)
      }
    }

    // sol / lua sobre o Tejo
    const sunX = W * 0.68
    const sunY = H * (0.48 - k * 0.24)
    if (k > 0.12) {
      const sg = c.createRadialGradient(sunX, sunY, 4, sunX, sunY, 76)
      sg.addColorStop(0, dusk > 0.4 ? 'rgba(255, 235, 180, 0.95)' : 'rgba(255, 250, 228, 0.92)')
      sg.addColorStop(0.35, dusk > 0.4 ? 'rgba(255, 184, 108, 0.42)' : 'rgba(255, 236, 188, 0.28)')
      sg.addColorStop(1, 'rgba(255, 210, 140, 0)')
      c.fillStyle = sg
      c.fillRect(sunX - 80, 0, 160, H * 0.65)
    } else {
      c.fillStyle = '#ece8d8'
      c.beginPath()
      c.arc(W * 0.72, H * 0.2, 11, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = lerpRgb(topNight, topDay, k)
      c.beginPath()
      c.arc(W * 0.72 + 5, H * 0.2 - 2, 10, 0, Math.PI * 2)
      c.fill()
    }

    // nuvens atlânticas leves
    if (k > 0.2) {
      c.fillStyle = `rgba(255, 246, 232, ${0.22 * k})`
      for (const [cx, cy2, rx, ry] of [[180, 44, 68, 12], [440, 34, 86, 14], [830, 50, 74, 12]]) {
        c.beginPath()
        c.ellipse(cx, cy2, rx, ry, 0, 0, Math.PI * 2)
        c.fill()
      }
    }

    // 2. Margem Sul (Almada) + silhueta do Cristo Rei
    c.fillStyle = lerpRgb([24, 30, 48], [134, 152, 174], k)
    c.beginPath()
    c.moveTo(0, H * 0.56)
    c.quadraticCurveTo(W * 0.16, H * 0.46, W * 0.34, H * 0.52)
    c.quadraticCurveTo(W * 0.58, H * 0.47, W * 0.82, H * 0.51)
    c.lineTo(W, H * 0.54)
    c.lineTo(W, H * 0.62)
    c.lineTo(0, H * 0.62)
    c.closePath()
    c.fill()
    // Cristo Rei (à esquerda da ponte)
    const crX = W * 0.52
    c.fillStyle = lerpRgb([30, 36, 54], [110, 124, 144], k)
    c.fillRect(crX - 3, H * 0.43, 6, 17)
    c.fillRect(crX - 7, H * 0.445, 14, 2.5)

    // 3. Rio Tejo com reflexo luminoso
    const river = c.createLinearGradient(0, H * 0.55, 0, H * 0.78)
    river.addColorStop(0, lerpRgb([20, 32, 54], [94, 148, 184], k))
    river.addColorStop(1, lerpRgb([14, 22, 38], [62, 114, 154], k))
    c.fillStyle = river
    c.fillRect(0, H * 0.55, W, H * 0.25)
    // cintilação no Tejo
    for (let i = 0; i < 42; i++) {
      const sx = sunX - 110 + ((i * 53) % 220)
      const sy = H * 0.57 + (i % 10) * 5.2
      c.fillStyle = k > 0.2 ? `rgba(255, 228, 168, ${0.28 + 0.3 * dusk})` : 'rgba(255, 198, 112, 0.26)'
      c.fillRect(sx, sy, 14 + (i % 4) * 8, 1.8)
    }

    // 4. Ponte 25 de Abril (torres vermelho-terracota e cabos suspensos)
    const bridgeColor = lerpRgb([74, 34, 34], [186, 66, 54], 0.25 + k * 0.75)
    const t1 = W * 0.58
    const t2 = W * 0.84
    const deckY = H * 0.59
    c.strokeStyle = bridgeColor
    c.fillStyle = bridgeColor
    // tabuleiro
    c.fillRect(W * 0.42, deckY, W * 0.56, 4)
    // duas torres principais
    for (const tx of [t1, t2]) {
      c.fillRect(tx - 3.5, H * 0.37, 2.5, deckY - H * 0.37 + 16)
      c.fillRect(tx + 1.5, H * 0.37, 2.5, deckY - H * 0.37 + 16)
      c.fillRect(tx - 3.5, H * 0.41, 7.5, 2)
      c.fillRect(tx - 3.5, H * 0.49, 7.5, 2)
    }
    // cabos catenários
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(W * 0.43, deckY)
    c.quadraticCurveTo((W * 0.43 + t1) / 2, H * 0.54, t1, H * 0.38)
    c.quadraticCurveTo((t1 + t2) / 2, H * 0.58, t2, H * 0.38)
    c.quadraticCurveTo((t2 + W * 0.98) / 2, H * 0.54, W * 0.98, deckY)
    c.stroke()
    // luzes do tabuleiro à noite
    if (night > 0.35) {
      c.fillStyle = `rgba(255, 214, 140, ${Math.min(1, night * 1.1)})`
      for (let bx = W * 0.44; bx < W * 0.96; bx += 16) c.fillRect(bx, deckY - 1.5, 3, 2)
    }

    // 5. Colina e telhados pombalinos de Lisboa (Alfama / Príncipe Real)
    const facadeColors: [number, number, number][] = [
      [235, 214, 178], // creme lioz
      [224, 184, 124], // ocre pombalino
      [216, 168, 152], // rosa velho lisboeta
      [230, 224, 210], // calcário claro
      [196, 154, 114], // terracota suave
    ]
    const roofDay: [number, number, number] = [184, 92, 58]
    const roofNight: [number, number, number] = [54, 30, 26]
    // camada de fundo de edifícios
    for (let i = 0; i < 22; i++) {
      const bx = i * 48 - 10
      const bw = 46 + (i % 3) * 14
      const bh = 42 + ((i * 23) % 34)
      const by = H - bh - 12
      const base = facadeColors[i % facadeColors.length]
      c.fillStyle = lerpRgb([base[0] * 0.22, base[1] * 0.22, base[2] * 0.28], base, 0.18 + k * 0.82)
      c.fillRect(bx, by, bw, bh + 14)
      // telhado de telha portuguesa
      c.fillStyle = lerpRgb(roofNight, roofDay, k)
      c.beginPath()
      c.moveTo(bx - 3, by + 2)
      c.lineTo(bx + bw / 2, by - 11 - (i % 3) * 3)
      c.lineTo(bx + bw + 3, by + 2)
      c.closePath()
      c.fill()
      // pequenas janelas pombalinas (acendem quente à noite!)
      const cols = Math.max(2, Math.floor(bw / 15))
      for (let r = 0; r < 2; r++) {
        for (let cc = 0; cc < cols; cc++) {
          const lit = night > 0.3 && (i + r * 3 + cc * 5) % 3 === 0
          c.fillStyle = lit ? `rgba(255, 206, 128, ${0.75 + 0.25 * night})` : lerpRgb([22, 26, 38], [86, 78, 70], k)
          c.fillRect(bx + 7 + cc * 13, by + 9 + r * 16, 6, 10)
        }
      }
    }
    // cúpula discreta de igreja lisboeta à esquerda
    c.fillStyle = lerpRgb([58, 58, 66], [234, 226, 212], k)
    c.beginPath()
    c.arc(W * 0.19, H * 0.74, 22, Math.PI, 0)
    c.fill()
    c.fillRect(W * 0.19 - 2, H * 0.62, 4, 12)
    // ciprestes mediterrânicos em primeiro plano
    c.fillStyle = lerpRgb([16, 28, 22], [44, 74, 52], k)
    for (const [cx, ch] of [[W * 0.08, 42], [W * 0.11, 32], [W * 0.91, 38]]) {
      c.beginPath()
      c.ellipse(cx, H - ch / 2 + 4, 7, ch / 2, 0, 0, Math.PI * 2)
      c.fill()
    }

    // atualiza intensidade da mancha solar no chão
    sunWashMat.opacity = k > 0.2 ? (k - 0.2) * 0.19 : 0
    tex.needsUpdate = true
  }

  return { drawLisbon, sunWashMat }
}

/* ---------------- candeeiros quentes (secretária + pé) ---------------- */

function museDeskLamp(x: number, y: number, z: number, m: LocalMats, lampShadeMat: THREE.MeshStandardMaterial) {
  const g = new THREE.Group()
  addCyl(g, 0.085, 0.095, 0.022, m.matteBlack, 0, 0.011, 0, 18)
  addCyl(g, 0.014, 0.016, 0.34, m.brass, 0, 0.18, 0, 10)
  // cúpula arquitetónica preta por fora, abajur quente por baixo
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), m.matteBlack)
  hood.position.set(0, 0.34, 0)
  hood.castShadow = true
  g.add(hood)
  const inner = new THREE.Mesh(new THREE.CircleGeometry(0.125, 16), lampShadeMat)
  inner.rotation.x = Math.PI / 2
  inner.position.set(0, 0.335, 0)
  g.add(inner)
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), m.amberEmissive)
  glow.position.set(0, 0.32, 0)
  g.add(glow)
  g.position.set(x, y, z)
  return g
}

function museFloorLamp(x: number, z: number, m: LocalMats, lampShadeMat: THREE.MeshStandardMaterial) {
  const g = new THREE.Group()
  // base pesada em aço preto + anel em latão
  addCyl(g, 0.17, 0.18, 0.045, m.matteBlack, 0, 0.022, 0, 20)
  addCyl(g, 0.14, 0.14, 0.012, m.brass, 0, 0.05, 0, 20)
  // haste esguia preta mate + braço curvo em latão sobre o sofá
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.05, 0),
    new THREE.Vector3(0, 1.44, 0),
    new THREE.Vector3(0.16, 1.72, -0.14),
    new THREE.Vector3(0.32, 1.66, -0.26),
  ])
  const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.015, 8, false), m.matteBlack)
  stem.castShadow = true
  g.add(stem)
  addCyl(g, 0.026, 0.026, 0.05, m.brass, 0.32, 1.64, -0.26, 12)
  // abajur cilíndrico em linho quente
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.24, 18), lampShadeMat)
  shade.position.set(0.32, 1.52, -0.26)
  shade.castShadow = true
  g.add(shade)
  const bulbGlow = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), m.amberEmissive)
  bulbGlow.rotation.x = Math.PI / 2
  bulbGlow.position.set(0.32, 1.405, -0.26)
  g.add(bulbGlow)
  g.position.set(x, 0, z)
  return g
}

/* ---------------- estação de café de especialidade ---------------- */

function buildCoffeeBar(g: THREE.Group, m: LocalMats) {
  const cb = MUSE_STUDIO.coffeeBar
  const bar = new THREE.Group()
  // corpo em nogueira escura fumada com pés pretos recuados e tampo em pedra lioz
  addBox(bar, cb.w - 0.04, 0.64, cb.d - 0.04, m.walnutDark, 0, 0.46, 0, 0.015)
  addBox(bar, cb.w, 0.045, cb.d, m.lioz, 0, 0.805, 0, 0.01)
  // portas ripadas subtis voltadas para dentro da sala (-X) + puxadores em latão
  for (let i = 0; i < 14; i++) {
    const rz = -cb.d / 2 + 0.12 + (i * (cb.d - 0.24)) / 13
    addBox(bar, 0.015, 0.56, 0.035, m.walnutDeep, -cb.w / 2 + 0.012, 0.46, rz)
  }
  for (const pz of [-0.22, 0.22]) {
    addBox(bar, 0.022, 0.16, 0.016, m.brass, -cb.w / 2 - 0.005, 0.48, pz)
  }
  for (const dx of [-cb.w / 2 + 0.08, cb.w / 2 - 0.08]) {
    for (const dz of [-cb.d / 2 + 0.12, cb.d / 2 - 0.12]) {
      addCyl(bar, 0.018, 0.015, 0.14, m.matteBlack, dx, 0.07, dz, 8)
    }
  }

  // máquina espresso de especialidade preta mate (virada para -X)
  const espZ = -0.34
  addBox(bar, 0.36, 0.36, 0.4, m.matteBlack, 0.03, 1.005, espZ, 0.02)
  addBox(bar, 0.1, 0.035, 0.34, m.steelChrome, -0.15, 0.845, espZ, 0.006)
  // grupo de extração em aço + porta-filtro com cabo de nogueira
  addCyl(bar, 0.042, 0.042, 0.06, m.steelChrome, -0.14, 1.05, espZ, 14)
  addBox(bar, 0.12, 0.022, 0.024, m.walnutDark, -0.22, 1.02, espZ + 0.02, 0.006)
  // manómetro / indicador quente âmbar
  addCyl(bar, 0.024, 0.024, 0.012, m.brass, -0.152, 1.12, espZ - 0.11, 12).rotation.z = Math.PI / 2
  addBox(bar, 0.01, 0.016, 0.03, m.amberLed, -0.153, 1.12, espZ + 0.11)
  // chávenas de porcelana aquecidas no topo da máquina
  for (const dz of [-0.1, 0, 0.1]) {
    addCyl(bar, 0.032, 0.028, 0.052, m.porcelain, 0.03, 1.21, espZ + dz, 12)
  }

  // moinho de café de precisão preto mate
  const grZ = 0.2
  addBox(bar, 0.18, 0.24, 0.18, m.matteBlack, 0.02, 0.945, grZ, 0.015)
  addCyl(bar, 0.07, 0.055, 0.14, m.glassDark, 0.02, 1.13, grZ, 14)
  addCyl(bar, 0.074, 0.074, 0.018, m.walnutDark, 0.02, 1.21, grZ, 14)

  // tabuleiro de nogueira com jarro de vidro + lata hermética de grão
  const trZ = 0.62
  addBox(bar, 0.32, 0.018, 0.42, m.walnutDark, 0, 0.836, trZ, 0.006)
  addCyl(bar, 0.052, 0.066, 0.15, m.glassDark, -0.04, 0.92, trZ - 0.08, 14)
  addCyl(bar, 0.056, 0.056, 0.14, m.matteBlack, 0.04, 0.915, trZ + 0.1, 14)
  addCyl(bar, 0.058, 0.058, 0.02, m.walnutDark, 0.04, 0.99, trZ + 0.1, 14)

  bar.position.set(cb.x, 0, cb.z)
  g.add(bar)
}

/* ---------------- sofá executivo + mesa de apoio ---------------- */

function buildLoungeArea(g: THREE.Group, m: LocalMats) {
  const sf = MUSE_STUDIO.sofa
  // sofá orientado para Este (+X), encostado sob a janela de Lisboa (altura total 0,80 m < peitoril 0,86 m)
  const sofa = new THREE.Group()
  // base / rodapé arquitetónico em nogueira escura
  addBox(sofa, sf.w - 0.04, 0.11, sf.d - 0.04, m.walnutDark, 0, 0.155, 0, 0.015)
  for (const dx of [-sf.w / 2 + 0.12, sf.w / 2 - 0.12]) {
    for (const dz of [-sf.d / 2 + 0.14, sf.d / 2 - 0.14]) {
      addCyl(sofa, 0.022, 0.017, 0.1, m.matteBlack, dx, 0.05, dz, 10)
    }
  }
  // 3 almofadas de assento amplas em lã antracite
  for (let i = -1; i <= 1; i++) {
    addBox(sofa, 0.78, 0.16, 0.64, m.charcoalFab, 0.06, 0.29, i * 0.67, 0.055)
    // almofada de encosto ligeiramente inclinada
    const back = addBox(sofa, 0.2, 0.42, 0.64, m.charcoalFab, -0.32, 0.56, i * 0.67, 0.06)
    back.rotation.z = 0.12
  }
  // costas estruturais e braços retilíneos limpos
  addBox(sofa, 0.14, 0.58, sf.d, m.charcoalFab, -sf.w / 2 + 0.07, 0.48, 0, 0.04)
  for (const sz of [-1, 1]) {
    addBox(sofa, sf.w, 0.48, 0.16, m.charcoalFab, 0, 0.42, sz * (sf.d / 2 - 0.08), 0.045)
  }
  // 2 almofadas de acento quentes (cognac e ocre)
  const p1 = addBox(sofa, 0.11, 0.3, 0.34, m.cognac, -0.14, 0.49, -0.78, 0.04)
  p1.rotation.set(0.18, 0.28, 0.18)
  const p2 = addBox(sofa, 0.11, 0.28, 0.32, m.ochre, -0.14, 0.48, 0.78, 0.04)
  p2.rotation.set(-0.16, -0.26, 0.18)
  sofa.position.set(sf.x, 0, sf.z)
  g.add(sofa)

  // mesa de apoio em nogueira escura + aço preto
  const ct = MUSE_STUDIO.coffeeTable
  const table = new THREE.Group()
  addBox(table, ct.w, 0.042, ct.d, m.walnutDark, 0, 0.39, 0, 0.012)
  for (const dz of [-ct.d / 2 + 0.12, ct.d / 2 - 0.12]) {
    addBox(table, ct.w - 0.1, 0.025, 0.025, m.matteBlack, 0, 0.015, dz)
    for (const dx of [-ct.w / 2 + 0.06, ct.w / 2 - 0.06]) {
      addBox(table, 0.025, 0.36, 0.025, m.matteBlack, dx, 0.195, dz)
    }
  }
  // 1 livro fechado de arquitetura + 1 chávena preta com café sobre base em latão (zero lixo visual)
  addBox(table, 0.24, 0.026, 0.3, m.feltDark, -0.04, 0.424, -0.22, 0.004)
  addCyl(table, 0.055, 0.055, 0.008, m.brass, 0.08, 0.415, 0.26, 14)
  addCyl(table, 0.036, 0.032, 0.072, m.matteBlack, 0.08, 0.454, 0.26, 14)
  addCyl(table, 0.031, 0.031, 0.004, m.walnutDeep, 0.08, 0.489, 0.26, 12)
  table.position.set(ct.x, 0, ct.z)
  g.add(table)
}

/* ---------------- secretária L madeira escura + 2 ultrawide + MacBook ---------------- */

function buildCommandDesk(
  g: THREE.Group,
  dynamicGroup: THREE.Group,
  m: LocalMats,
  lampShadeMat: THREE.MeshStandardMaterial,
  textures: THREE.Texture[],
) {
  const aw = MUSE_STUDIO.acousticWall
  const dm = MUSE_STUDIO.deskMain
  const dw = MUSE_STUDIO.deskWing

  // 1. Painel acústico ripado em nogueira escura atrás da secretária + luz quente indireta 2700K no topo
  addBox(g, aw.w, 2.0, 0.024, m.feltDark, aw.x, 1.1, aw.z, 0)
  const slats = 25
  for (let i = 0; i < slats; i++) {
    const sx = aw.x - aw.w / 2 + 0.08 + (i * (aw.w - 0.16)) / (slats - 1)
    addBox(g, 0.062, 2.0, 0.042, m.walnutDark, sx, 1.1, aw.z + 0.022)
  }
  addBox(g, aw.w - 0.08, 0.022, 0.03, m.amberEmissive, aw.x, 2.115, aw.z + 0.036)

  // 2. Secretária em L esculpida em nogueira escura fumada (união limpa em x = -5,00)
  addBox(g, dm.w, 0.05, dm.d, m.walnutDark, dm.x, 0.745, dm.z, 0.012)
  addBox(g, dw.w, 0.05, dw.d, m.walnutDark, dw.x, 0.745, dw.z, 0.012)
  // avental recuado + calha oculta de cabos
  addBox(g, dm.w - 0.24, 0.045, dm.d - 0.26, m.walnutDeep, dm.x, 0.695, dm.z)
  addBox(g, dw.w - 0.18, 0.045, dw.d - 0.24, m.walnutDeep, dw.x, 0.695, dw.z)
  addBox(g, 1.85, 0.075, 0.12, m.matteBlack, dm.x, 0.635, dm.z - 0.34)

  // pés arquitetónicos em aço preto mate com ponteiras subtis de latão
  const legs: [number, number][] = [
    [dm.x - dm.w / 2 + 0.12, dm.z - dm.d / 2 + 0.1],
    [dm.x - dm.w / 2 + 0.12, dm.z + dm.d / 2 - 0.1],
    [dw.x + dw.w / 2 - 0.1, dw.z - dw.d / 2 + 0.1],
    [dw.x + dw.w / 2 - 0.1, dw.z + dw.d / 2 - 0.1],
    [dw.x - dw.w / 2 + 0.1, dw.z + dw.d / 2 - 0.1],
  ]
  for (const [lx, lz] of legs) {
    addBox(g, 0.044, 0.69, 0.044, m.matteBlack, lx, 0.375, lz)
    addBox(g, 0.046, 0.028, 0.046, m.brass, lx, 0.014, lz)
  }
  // travessas horizontais discretas nos topos exteriores
  addBox(g, 0.036, 0.036, dm.d - 0.22, m.matteBlack, dm.x - dm.w / 2 + 0.12, 0.08, dm.z)
  addBox(g, dw.w - 0.22, 0.036, 0.036, m.matteBlack, dw.x, 0.08, dw.z + dw.d / 2 - 0.1)

  // tapete de secretária em feltro antracite + teclado mecânico preto + rato ergonómico preto
  addBox(g, 1.24, 0.008, 0.44, m.feltDark, dm.x, 0.774, dm.z + 0.21, 0.004)
  addBox(g, 0.42, 0.018, 0.135, m.matteBlack, dm.x - 0.06, 0.786, dm.z + 0.24, 0.006)
  addBox(g, 0.39, 0.006, 0.115, m.graphiteMesh, dm.x - 0.06, 0.798, dm.z + 0.24)
  addBox(g, 0.022, 0.008, 0.02, m.brass, dm.x - 0.24, 0.8, dm.z + 0.195)
  addBox(g, 0.062, 0.024, 0.105, m.matteBlack, dm.x + 0.3, 0.788, dm.z + 0.25, 0.014)

  // 3. Dois monitores Ultrawide 21:9 em braço articulado central único
  addBox(g, 0.12, 0.025, 0.1, m.matteBlack, dm.x, 0.782, dm.z - 0.38, 0.005)
  addCyl(g, 0.024, 0.026, 0.44, m.matteBlack, dm.x, 1.0, dm.z - 0.38, 12)

  const screenMats: THREE.MeshStandardMaterial[] = []
  MUSE_STUDIO.monitors.forEach((mon, idx) => {
    const monGroup = new THREE.Group()
    // braço articulado + suporte VESA até ao monitor
    const armLen = Math.abs(mon.x - dm.x)
    const dir = mon.x < dm.x ? -1 : 1
    addBox(g, armLen, 0.028, 0.028, m.steelDark, dm.x + (dir * armLen) / 2, 1.18, dm.z - 0.34)
    addBox(monGroup, 0.056, 0.056, 0.13, m.steelDark, 0, 0, -0.075)
    // moldura ultrafina preta mate (estática)
    addBox(monGroup, mon.w, mon.h, 0.028, m.matteBlack, 0, 0, 0, 0.008)
    addBox(monGroup, mon.w - 0.02, 0.012, 0.03, m.steelDark, 0, -mon.h / 2 + 0.008, 0.002)
    monGroup.position.set(mon.x, 1.18, mon.z)
    monGroup.rotation.y = mon.rotY
    g.add(monGroup)

    // ecrã 21:9 dinâmico (acende com o estado real do Muse)
    const tex = ultrawideTexture(idx === 0 ? 'left' : 'right')
    textures.push(tex)
    const sm = new THREE.MeshStandardMaterial({
      color: '#0b0e12',
      roughness: 0.2,
      metalness: 0.12,
      emissive: '#ffffff',
      emissiveMap: tex,
      emissiveIntensity: 0,
    })
    screenMats.push(sm)
    const scrWrap = new THREE.Group()
    scrWrap.position.set(mon.x, 1.18, mon.z)
    scrWrap.rotation.y = mon.rotY
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(mon.w - 0.03, mon.h - 0.036), sm)
    scr.position.set(0, 0.004, 0.016)
    scrWrap.add(scr)
    dynamicGroup.add(scrWrap)
  })

  // 4. MacBook Pro 16" prateado em suporte baixo inclinado na asa direita do L
  const mb = MUSE_STUDIO.macbook
  const mbGroup = new THREE.Group()
  // suporte minimalista em alumínio anodizado escuro
  addBox(mbGroup, 0.26, 0.032, 0.2, m.steelDark, 0, 0.016, -0.01, 0.005)
  // base prateada do MacBook
  const base = addBox(mbGroup, mb.w, 0.014, mb.d, m.silver, 0, 0.042, 0, 0.004)
  base.rotation.x = 0.12
  const kb = addBox(mbGroup, mb.w - 0.06, 0.004, 0.12, m.matteBlack, 0, 0.052, -0.02)
  kb.rotation.x = 0.12
  // tampa aberta prateada (estática)
  const lidPivot = new THREE.Group()
  lidPivot.position.set(0, 0.056, -mb.d / 2 + 0.01)
  lidPivot.rotation.x = -0.24
  addBox(lidPivot, mb.w, 0.24, 0.008, m.silver, 0, 0.12, 0, 0.003)
  mbGroup.add(lidPivot)
  mbGroup.position.set(mb.x, 0.77, mb.z)
  mbGroup.rotation.y = mb.rotY
  g.add(mbGroup)

  // ecrã dinâmico do MacBook (acompanha exatamente a tampa)
  const mbTex = macbookTexture()
  textures.push(mbTex)
  const mbScreenMat = new THREE.MeshStandardMaterial({
    color: '#0b0e12',
    roughness: 0.2,
    metalness: 0.1,
    emissive: '#ffffff',
    emissiveMap: mbTex,
    emissiveIntensity: 0,
  })
  screenMats.push(mbScreenMat)
  const mbDynWrap = new THREE.Group()
  mbDynWrap.position.set(mb.x, 0.77, mb.z)
  mbDynWrap.rotation.y = mb.rotY
  const mbDynLid = new THREE.Group()
  mbDynLid.position.set(0, 0.056, -mb.d / 2 + 0.01)
  mbDynLid.rotation.x = -0.24
  const mbScr = new THREE.Mesh(new THREE.PlaneGeometry(mb.w - 0.022, 0.214), mbScreenMat)
  mbScr.position.set(0, 0.122, 0.006)
  mbDynLid.add(mbScr)
  mbDynWrap.add(mbDynLid)
  dynamicGroup.add(mbDynWrap)

  // 5. Apontamentos limpos na secretária: candeeiro quente à esquerda, chávena de café preta na asa, mini suculenta
  g.add(museDeskLamp(MUSE_STUDIO.lamps.desk.x, 0.77, MUSE_STUDIO.lamps.desk.z, m, lampShadeMat))
  addCyl(g, 0.052, 0.052, 0.008, m.walnutDeep, dw.x - 0.06, 0.774, -6.12, 14)
  addCyl(g, 0.034, 0.03, 0.072, m.matteBlack, dw.x - 0.06, 0.814, -6.12, 14)
  addCyl(g, 0.029, 0.029, 0.004, m.walnutDeep, dw.x - 0.06, 0.849, -6.12, 12)
  // mini planta escultural na ponta sul da asa
  addCyl(g, 0.065, 0.055, 0.1, m.potDark, dw.x + 0.14, 0.82, -5.0, 12)
  const miniCrown = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.088, 1),
    new THREE.MeshStandardMaterial({ color: '#4d7351', roughness: 0.85, flatShading: true }),
  )
  miniCrown.position.set(dw.x + 0.14, 0.91, -5.0)
  miniCrown.scale.set(1.15, 0.8, 1.15)
  miniCrown.castShadow = true
  g.add(miniCrown)

  return screenMats
}

/* ---------------- cadeira ergonómica preta (rola com o Muse) ---------------- */

export function museChair(): THREE.Group {
  const g = new THREE.Group()
  const metalBlack = new THREE.MeshStandardMaterial({ color: P.matteBlack, roughness: 0.34, metalness: 0.7 })
  const meshBlack = new THREE.MeshStandardMaterial({ color: '#1f2125', roughness: 0.86, metalness: 0.05 })
  const spineDark = new THREE.MeshStandardMaterial({ color: '#2b2e34', roughness: 0.38, metalness: 0.6 })

  // base estrela de 5 raios em alumínio preto mate + rodízios duplos
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = addBox(g, 0.046, 0.032, 0.3, metalBlack, Math.sin(a) * 0.15, 0.068, Math.cos(a) * 0.15, 0.008)
    leg.rotation.y = a
    addCyl(g, 0.026, 0.026, 0.036, metalBlack, Math.sin(a) * 0.295, 0.028, Math.cos(a) * 0.295, 10).rotation.z = Math.PI / 2
  }
  addCyl(g, 0.028, 0.032, 0.33, spineDark, 0, 0.245, 0, 14)

  // assento ergonómico preto com concha fina inferior
  addBox(g, 0.52, 0.032, 0.49, metalBlack, 0, 0.42, 0, 0.012)
  addBox(g, 0.5, 0.075, 0.47, meshBlack, 0, 0.465, 0.01, 0.032)

  // costas altas em malha preta com coluna dorsal, apoio lombar e encosto de cabeça
  addBox(g, 0.065, 0.54, 0.038, spineDark, 0, 0.72, -0.265, 0.01)
  const backFrame = addBox(g, 0.48, 0.54, 0.036, metalBlack, 0, 0.82, -0.235, 0.016)
  backFrame.rotation.x = -0.11
  const backMesh = addBox(g, 0.43, 0.49, 0.044, meshBlack, 0, 0.82, -0.228, 0.018)
  backMesh.rotation.x = -0.11
  // barra lombar horizontal ergonómica
  addBox(g, 0.44, 0.055, 0.028, spineDark, 0, 0.67, -0.248, 0.01)
  // encosto de cabeça fino integrado
  const headRest = addBox(g, 0.28, 0.13, 0.048, meshBlack, 0, 1.15, -0.255, 0.022)
  headRest.rotation.x = 0.08
  addBox(g, 0.05, 0.08, 0.025, metalBlack, 0, 1.09, -0.265)

  // braços em T pretos mate
  for (const s of [-1, 1]) {
    addBox(g, 0.038, 0.21, 0.038, metalBlack, s * 0.275, 0.56, 0.02, 0.008)
    addBox(g, 0.068, 0.028, 0.27, meshBlack, s * 0.275, 0.675, 0.04, 0.012)
  }
  return g
}

/* ---------------- montagem completa do gabinete do Muse ---------------- */

export function museRoom(lampShade: THREE.MeshStandardMaterial, glassMat: THREE.Material) {
  const textures: THREE.Texture[] = []
  const m = createLocalMaterials(textures)
  const staticGroup = new THREE.Group()
  const dynamicGroup = new THREE.Group()

  for (const r of MUSE_RUGS) staticGroup.add(museRugMesh(r, textures))
  const screens = buildCommandDesk(staticGroup, dynamicGroup, m, lampShade, textures)
  const chalk = buildChalkboard(staticGroup, dynamicGroup, m, textures)
  const lisbon = buildLisbonWindow(staticGroup, dynamicGroup, m, glassMat, textures)
  buildLoungeArea(staticGroup, m)
  buildCoffeeBar(staticGroup, m)
  staticGroup.add(museFloorLamp(MUSE_STUDIO.lamps.floor.x, MUSE_STUDIO.lamps.floor.z, m, lampShade))
  for (const p of MUSE_PLANTS) staticGroup.add(musePlant(p, m))

  return {
    staticGroup,
    dynamicGroup,
    textures,
    screens,
    drawChalkboard: chalk.draw,
    chalkboardMesh: chalk.mesh,
    drawLisbon: lisbon.drawLisbon,
    sunWashMat: lisbon.sunWashMat,
  }
}
