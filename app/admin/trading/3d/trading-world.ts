import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { brushedMetal, carpet, concrete, darkStone, fabric, plaster, tiles, woodFloor, woodPanel } from '../../office/3d/textures'
import { buildElevator3D } from '../../office/3d/elevator3d'
import { TD_FLOOR, TD_ROOMS, TD_TRADERS, type TraderId, type TradingRoomId } from './trading-layout'

/**
 * Construção arquitetónica realista do Piso 2 — Trading Floor.
 * Reutiliza os mesmos materiais PBR e técnicas do Office Etsy (textures.ts, RoundedBoxGeometry,
 * mergeStatic por material, texturas canvas de alta definição para velas NQ/ES, janelas de noite,
 * quadros de estratégia/risco/resultados, néon contido e elevador 3D ao lado do Maurício).
 */

const WALL_H = 1.12
const WALL_T = 0.12
const BACK_WALL_H = 2.22

type Mats = ReturnType<typeof makeMaterials>

function makeMaterials() {
  const tex: THREE.Texture[] = []
  const keep = <T extends { map: THREE.Texture; normal: THREE.Texture }>(t: T) => {
    tex.push(t.map, t.normal)
    return t
  }
  const walnutBoss = keep(woodFloor('#433024'))
  const oakRaf = keep(woodFloor('#2f3742'))
  const oakInes = keep(woodFloor('#3a2e38'))
  const oakTom = keep(woodFloor('#2c3831'))
  const loungeCarp = keep(carpet('#1e2a3f'))
  const meetCarp = keep(carpet('#1a2539'))
  const kitchenTile = keep(tiles('#273140'))
  const corrConc = keep(concrete('#1c2433'))
  const wallPlas = keep(plaster('#172033'))
  const darkWood = keep(woodPanel('#4b3424'))
  const smokeWood = keep(woodPanel('#322620'))
  const stoneTex = keep(darkStone('#1b2230'))
  const steelBrush = keep(brushedMetal('#8c98a8'))
  const sofaCharcoal = keep(fabric('#262d3a'))
  const sofaNavy = keep(fabric('#1e3148'))

  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...p })
  const live = (p: THREE.MeshStandardMaterialParameters) => {
    const m = std(p)
    m.userData.board = true
    return m
  }

  return {
    tex,
    floor: {
      mauricio: std({ map: walnutBoss.map, normalMap: walnutBoss.normal, roughness: 0.5 }),
      rafael: std({ map: oakRaf.map, normalMap: oakRaf.normal, roughness: 0.56 }),
      ines: std({ map: oakInes.map, normalMap: oakInes.normal, roughness: 0.56 }),
      tomas: std({ map: oakTom.map, normalMap: oakTom.normal, roughness: 0.56 }),
      descanso: std({ map: loungeCarp.map, normalMap: loungeCarp.normal, roughness: 0.94 }),
      cozinha: std({ map: kitchenTile.map, normalMap: kitchenTile.normal, roughness: 0.38 }),
      reunioes: std({ map: meetCarp.map, normalMap: meetCarp.normal, roughness: 0.94 }),
      corridor: std({ map: corrConc.map, normalMap: corrConc.normal, roughness: 0.44 }),
    } as Record<TradingRoomId | 'corridor', THREE.MeshStandardMaterial>,
    wall: std({ map: wallPlas.map, normalMap: wallPlas.normal, roughness: 0.88 }),
    trim: std({ color: '#2b3850', roughness: 0.45, metalness: 0.35 }),
    base: std({ color: '#101726', roughness: 0.6 }),
    slab: std({ color: '#0d1424', roughness: 0.88 }),
    walnut: std({ map: darkWood.map, normalMap: darkWood.normal, roughness: 0.44, metalness: 0.04 }),
    walnutDeep: std({ map: smokeWood.map, normalMap: smokeWood.normal, roughness: 0.54 }),
    meetingTop: new THREE.MeshPhysicalMaterial({ map: darkWood.map, normalMap: darkWood.normal, roughness: 0.28, clearcoat: 0.65, clearcoatRoughness: 0.2 }),
    stone: std({ map: stoneTex.map, normalMap: stoneTex.normal, roughness: 0.48, metalness: 0.14 }),
    matteBlack: std({ color: '#131720', roughness: 0.36, metalness: 0.72 }),
    steelDark: std({ color: '#232a36', roughness: 0.32, metalness: 0.8 }),
    brushedSteel: std({ map: steelBrush.map, normalMap: steelBrush.normal, roughness: 0.26, metalness: 0.86 }),
    chrome: std({ color: '#cfd7e2', roughness: 0.18, metalness: 0.92 }),
    brass: std({ color: '#cfa155', roughness: 0.28, metalness: 0.82 }),
    feltDark: std({ color: '#181c24', roughness: 0.95 }),
    sofaDark: std({ map: sofaCharcoal.map, normalMap: sofaCharcoal.normal, roughness: 0.92 }),
    sofaBlue: std({ map: sofaNavy.map, normalMap: sofaNavy.normal, roughness: 0.92 }),
    cognac: std({ color: '#9c5f38', roughness: 0.88 }),
    poufPetrol: std({ color: '#1c5368', roughness: 0.92 }),
    poufAmber: std({ color: '#b47232', roughness: 0.92 }),
    glassSmoked: new THREE.MeshPhysicalMaterial({ color: '#1b3148', roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.34, envMapIntensity: 1.3, depthWrite: false }),
    ceramic: std({ color: '#ece9e1', roughness: 0.24 }),
    soil: std({ color: '#2f231a', roughness: 1 }),
    leafDark: std({ color: '#2b4c39', roughness: 0.66, side: THREE.DoubleSide }),
    leafMid: std({ color: '#3f6a4b', roughness: 0.64, side: THREE.DoubleSide }),
    leafLight: std({ color: '#54825b', roughness: 0.66, side: THREE.DoubleSide }),
    potDark: std({ color: '#1f2530', roughness: 0.7 }),
    potWarm: std({ color: '#6b4538', roughness: 0.76 }),
    pingPongTop: std({ color: '#123d52', roughness: 0.42 }),
    pingPongLine: std({ color: '#e6edf7', roughness: 0.5 }),
    pingPongNet: std({ color: '#b8c8d8', roughness: 0.8, transparent: true, opacity: 0.65 }),
    paddleRed: std({ color: '#b83c3c', roughness: 0.5 }),
    whiteBall: std({ color: '#f5f5f2', roughness: 0.3 }),
    amberGlow: live({ color: '#ffe4b5', emissive: '#ffab3d', emissiveIntensity: 1.15, roughness: 0.3 }),
    cyanGlow: live({ color: '#a5f3fc', emissive: '#22d3ee', emissiveIntensity: 1.1, roughness: 0.25 }),
    limeLed: live({ color: '#d9f99d', emissive: '#84cc16', emissiveIntensity: 1.4, roughness: 0.25 }),
    roseAccent: std({ color: '#d85b9a', roughness: 0.6 }),
    cyanAccent: std({ color: '#1cb4cc', roughness: 0.55 }),
    limeAccent: std({ color: '#84c528', roughness: 0.55 }),
    goldAccent: std({ color: '#d8a43a', roughness: 0.45, metalness: 0.4 }),
    books: std({ vertexColors: true, roughness: 0.74 }),
  }
}

/* ---------------- primitivas ---------------- */

function box(g: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, r = 0) {
  const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}

function cyl(g: THREE.Object3D, rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}

/* ---------------- texturas canvas (gráficos de velas sem números inventados, noite cidade, placas) ---------------- */

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Ecrã de trading com velas realistas, EMA/VWAP, volume e etiquetas estruturais (sem números inventados). */
function tradingChartTexture(opts: { title: string; accent: string; mode: 'candles' | 'risk' | 'code' | 'overview'; seed: number; vertical?: boolean }) {
  const cv = document.createElement('canvas')
  cv.width = opts.vertical ? 256 : 512
  cv.height = opts.vertical ? 420 : 288
  const W = cv.width
  const H = cv.height
  const c = cv.getContext('2d')!
  const r = rng(opts.seed)

  c.fillStyle = '#070d19'
  c.fillRect(0, 0, W, H)
  // barra de topo
  c.fillStyle = '#0f1a2e'
  c.fillRect(0, 0, W, 28)
  c.fillStyle = opts.accent
  c.fillRect(0, 26, W, 2)
  c.fillStyle = '#d8e7f8'
  c.font = '700 13px ui-monospace, system-ui, sans-serif'
  c.fillText(opts.title, 12, 18)

  if (opts.mode === 'candles') {
    // grelha subtil
    c.strokeStyle = 'rgba(130, 165, 210, 0.08)'
    c.lineWidth = 1
    for (let y = 52; y < H - 30; y += 36) {
      c.beginPath()
      c.moveTo(10, y)
      c.lineTo(W - 10, y)
      c.stroke()
    }
    for (let x = 40; x < W - 16; x += 64) {
      c.beginPath()
      c.moveTo(x, 34)
      c.lineTo(x, H - 18)
      c.stroke()
    }
    // velas NQ/ES
    const count = opts.vertical ? 18 : 34
    const step = (W - 32) / count
    let price = H * 0.56
    const ema: [number, number][] = []
    for (let i = 0; i < count; i++) {
      const open = price
      const delta = (r() - 0.47) * 34
      const close = Math.max(54, Math.min(H - 68, open - delta))
      const high = Math.min(open, close) - 4 - r() * 14
      const low = Math.max(open, close) + 4 + r() * 14
      const bull = close < open
      const cx = 18 + i * step + step * 0.5
      // volume na base
      const volH = 8 + r() * 24
      c.fillStyle = bull ? 'rgba(34, 211, 160, 0.24)' : 'rgba(244, 92, 108, 0.24)'
      c.fillRect(cx - step * 0.28, H - 10 - volH, step * 0.56, volH)
      // pavio + corpo
      c.strokeStyle = bull ? '#2dd4bf' : '#f45c6c'
      c.lineWidth = 1.4
      c.beginPath()
      c.moveTo(cx, high)
      c.lineTo(cx, low)
      c.stroke()
      c.fillStyle = bull ? '#2dd4bf' : '#f45c6c'
      const top = Math.min(open, close)
      const bodyH = Math.max(3, Math.abs(close - open))
      c.fillRect(cx - step * 0.28, top, step * 0.56, bodyH)
      price = close
      ema.push([cx, ema.length ? ema[ema.length - 1][1] * 0.76 + close * 0.24 : close])
    }
    // EMA + linha de estrutura
    c.strokeStyle = opts.accent
    c.lineWidth = 2
    c.beginPath()
    ema.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)))
    c.stroke()
    c.strokeStyle = 'rgba(251, 191, 36, 0.65)'
    c.setLineDash([5, 4])
    c.beginPath()
    c.moveTo(14, H * 0.44)
    c.lineTo(W - 14, H * 0.44)
    c.stroke()
    c.setLineDash([])
  } else if (opts.mode === 'risk') {
    const rows = opts.vertical ? 9 : 6
    const labels = ['DRAWDOWN DIÁRIO', 'DRAWDOWN MÁXIMO', 'CONSISTÊNCIA', 'TAMANHO POSIÇÃO', 'JANELA SESSÃO', 'LIMITE CONTRATOS', 'CHECKLIST PROP', 'EXPOSIÇÃO NQ/ES', 'STOP HARD']
    for (let i = 0; i < rows; i++) {
      const y = 44 + i * (opts.vertical ? 40 : 38)
      c.fillStyle = '#0e192d'
      c.fillRect(14, y, W - 28, 30)
      c.fillStyle = i % 3 === 0 ? opts.accent : '#2dd4bf'
      c.fillRect(14, y, 4, 30)
      c.fillStyle = '#b9cde6'
      c.font = '600 11px system-ui, sans-serif'
      c.fillText(labels[i % labels.length], 26, y + 19)
      // barra visual de estado (sem inventar números)
      const bw = W * 0.28
      const bx = W - bw - 24
      c.fillStyle = '#182742'
      c.fillRect(bx, y + 11, bw, 8)
      c.fillStyle = i === 1 ? '#fbbf24' : opts.accent
      c.fillRect(bx, y + 11, bw * (0.45 + r() * 0.42), 8)
    }
  } else if (opts.mode === 'code') {
    const lines = opts.vertical ? 22 : 14
    const cols = ['#a3e635', '#38bdf8', '#f472b6', '#fbbf24', '#94a3b8']
    for (let i = 0; i < lines; i++) {
      const y = 42 + i * 16
      let x = 16 + (i % 4 === 0 ? 0 : 14)
      for (let k = 0; k < 4; k++) {
        const len = 14 + r() * (opts.vertical ? 34 : 74)
        c.fillStyle = cols[Math.floor(r() * cols.length)]
        c.fillRect(x, y, Math.min(len, W - x - 14), 6)
        x += len + 8
        if (x > W - 28) break
      }
    }
  } else {
    // overview: blocos + curva de validação
    for (let i = 0; i < 3; i++) {
      c.fillStyle = '#0f1b30'
      c.fillRect(14 + i * 164, 40, 152, 54)
      c.fillStyle = [opts.accent, '#22d3ee', '#2dd4bf'][i]
      c.fillRect(24 + i * 164, 52, 46, 5)
      c.fillStyle = '#d8e7f8'
      c.fillRect(24 + i * 164, 68, 92, 10)
    }
    c.fillStyle = '#0d1729'
    c.fillRect(14, 108, W - 28, H - 122)
    c.strokeStyle = opts.accent
    c.lineWidth = 2.6
    c.beginPath()
    let y = H - 36
    for (let x = 26; x <= W - 26; x += 14) {
      y = Math.max(126, Math.min(H - 28, y - (r() - 0.36) * 14))
      if (x === 26) c.moveTo(x, y)
      else c.lineTo(x, y)
    }
    c.stroke()
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Janela panorâmica de cidade à noite (skyline iluminado, reflexos na água e céu estrelado). */
function nightCityTexture(wPx: number, hPx: number, seed: number) {
  const cv = document.createElement('canvas')
  cv.width = wPx
  cv.height = hPx
  const c = cv.getContext('2d')!
  const r = rng(seed)

  const sky = c.createLinearGradient(0, 0, 0, hPx * 0.72)
  sky.addColorStop(0, '#050914')
  sky.addColorStop(0.55, '#0c1830')
  sky.addColorStop(1, '#152746')
  c.fillStyle = sky
  c.fillRect(0, 0, wPx, hPx)

  // estrelas
  c.fillStyle = 'rgba(235, 244, 255, 0.7)'
  for (let i = 0; i < 55; i++) {
    c.fillRect(r() * wPx, r() * hPx * 0.42, i % 4 === 0 ? 2 : 1.2, i % 4 === 0 ? 2 : 1.2)
  }
  // halo urbano no horizonte
  const glow = c.createRadialGradient(wPx * 0.55, hPx * 0.72, 20, wPx * 0.55, hPx * 0.72, wPx * 0.55)
  glow.addColorStop(0, 'rgba(34, 211, 238, 0.16)')
  glow.addColorStop(0.5, 'rgba(245, 180, 90, 0.08)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  c.fillStyle = glow
  c.fillRect(0, 0, wPx, hPx)

  // torres / arranha-céus em duas camadas
  const horizon = hPx * 0.78
  for (let layer = 0; layer < 2; layer++) {
    let x = -10
    while (x < wPx + 10) {
      const bw = (layer === 0 ? 26 : 36) + r() * 42
      const bh = (layer === 0 ? 55 : 42) + r() * (layer === 0 ? hPx * 0.48 : hPx * 0.36)
      const by = horizon - bh
      c.fillStyle = layer === 0 ? '#0a1222' : '#060c18'
      c.fillRect(x, by, bw, bh + 4)
      // antena ocasional
      if (bh > hPx * 0.45 && r() > 0.55) {
        c.fillStyle = '#233657'
        c.fillRect(x + bw / 2 - 1, by - 18, 2, 18)
        c.fillStyle = '#f87171'
        c.fillRect(x + bw / 2 - 1.5, by - 20, 3, 3)
      }
      // janelas iluminadas quentes e ciano
      const cols = Math.max(2, Math.floor((bw - 8) / 8))
      const rows = Math.max(3, Math.floor((bh - 10) / 10))
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          if (r() > 0.42) continue
          const warm = r() > 0.28
          c.fillStyle = warm ? `rgba(255, 206, 128, ${0.42 + r() * 0.48})` : `rgba(103, 232, 249, ${0.35 + r() * 0.45})`
          c.fillRect(x + 5 + col * 8, by + 6 + row * 10, 4, 5)
        }
      }
      x += bw - 4 + r() * 10
    }
  }
  // água / avenida noturna com reflexos
  const water = c.createLinearGradient(0, horizon, 0, hPx)
  water.addColorStop(0, '#071122')
  water.addColorStop(1, '#040812')
  c.fillStyle = water
  c.fillRect(0, horizon, wPx, hPx - horizon)
  for (let i = 0; i < 60; i++) {
    c.fillStyle = i % 3 === 0 ? 'rgba(34, 211, 238, 0.26)' : 'rgba(255, 204, 122, 0.24)'
    c.fillRect(r() * wPx, horizon + 4 + r() * (hPx - horizon - 8), 10 + r() * 26, 2)
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Placa arquitetónica de parede (nome + cargo) — limpa e legível sem sprites flutuantes gigantes. */
function plaqueTexture(title: string, subtitle: string, accent: string) {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 144
  const c = cv.getContext('2d')!
  c.fillStyle = '#0c1424'
  c.fillRect(0, 0, 512, 144)
  c.strokeStyle = accent
  c.lineWidth = 4
  c.strokeRect(8, 8, 496, 128)
  c.fillStyle = accent
  c.fillRect(22, 26, 8, 92)
  c.fillStyle = '#f2f6fc'
  c.font = '800 44px system-ui, -apple-system, sans-serif'
  c.fillText(title, 48, 72)
  c.fillStyle = accent
  c.font = '700 24px system-ui, -apple-system, sans-serif'
  c.fillText(subtitle, 48, 110)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Quadro de estratégia & prop firms do Maurício ou ecrã pós-teste da sala de reuniões. */
function strategyBoardTexture(kind: 'boss' | 'meeting' | 'whiteboard') {
  const cv = document.createElement('canvas')
  cv.width = 1024
  cv.height = 512
  const c = cv.getContext('2d')!
  if (kind === 'whiteboard') {
    c.fillStyle = '#e7edf5'
    c.fillRect(0, 0, 1024, 512)
    c.fillStyle = '#0f172a'
    c.font = '800 32px system-ui, sans-serif'
    c.fillText('PÓS-TESTE · ITERAÇÃO DA ESTRATÉGIA', 42, 62)
    c.strokeStyle = '#94a3b8'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(42, 82)
    c.lineTo(980, 82)
    c.stroke()
    // fluxograma desenhado a marcador
    const boxes: [number, number, string, string][] = [
      [56, 130, '1. Setup NQ/ES', '#0284c7'],
      [310, 130, '2. Filtro Risco', '#be185d'],
      [564, 130, '3. Backtest', '#4d7c0f'],
      [800, 130, '4. Prop Firm', '#b45309'],
    ]
    boxes.forEach(([x, y, lbl, col], idx) => {
      c.strokeStyle = col
      c.lineWidth = 4
      c.strokeRect(x, y, 190, 96)
      c.fillStyle = col
      c.font = '700 22px system-ui, sans-serif'
      c.fillText(lbl, x + 16, y + 54)
      if (idx < boxes.length - 1) {
        c.strokeStyle = '#334155'
        c.lineWidth = 3
        c.beginPath()
        c.moveTo(x + 194, y + 48)
        c.lineTo(boxes[idx + 1][0] - 8, y + 48)
        c.stroke()
      }
    })
    // checklist de revisão
    const notes = ['✓ Rever entradas em abertura de NY', '✓ Confirmar regra de consistência e drawdown', '✓ Só aprovar o que sobrevive ao histórico', '✓ Execução real apenas com autorização do António']
    c.fillStyle = '#1e293b'
    c.font = '600 24px system-ui, sans-serif'
    notes.forEach((n, i) => c.fillText(n, 58, 296 + i * 48))
  } else {
    const grad = c.createLinearGradient(0, 0, 1024, 512)
    grad.addColorStop(0, kind === 'boss' ? '#11192a' : '#081326')
    grad.addColorStop(1, '#060c18')
    c.fillStyle = grad
    c.fillRect(0, 0, 1024, 512)
    const accent = kind === 'boss' ? '#fbbf24' : '#22d3ee'
    c.fillStyle = accent
    c.font = '800 34px system-ui, sans-serif'
    c.fillText(kind === 'boss' ? 'MAURÍCIO · ESTRATÉGIA & PROP FIRMS' : 'SALA DE REUNIÕES · REVISÃO PÓS-TESTE', 44, 64)
    c.fillStyle = 'rgba(255,255,255,0.12)'
    c.fillRect(44, 82, 936, 2)

    const cols = kind === 'boss'
      ? [
          ['FÓRMULA NQ / ES', '#22d3ee', ['Sessão Nova Iorque', 'Estrutura + Liquidez', 'Entrada disciplinada']],
          ['RISCO & PROP FIRMS', '#f472b6', ['Limite diário ativo', 'Consistência obrigatória', 'Proteção de drawdown']],
          ['BACKTESTING', '#a3e635', ['Validação histórica', 'Revisão pós-teste', 'Sem execução real auto']],
        ]
      : [
          ['SESSÃO TESTADA', '#22d3ee', ['NQ / ES Intraday', 'Registo de entradas', 'Qualidade de execução']],
          ['ANÁLISE DE ERROS', '#f472b6', ['Cortar ruído', 'Ajustar filtro de risco', 'Validar regras prop']],
          ['PRÓXIMA ITERAÇÃO', '#fbbf24', ['Novo ciclo backtest', 'Aprovação Maurício', 'Gate final António']],
        ]
    cols.forEach(([head, col, items], idx) => {
      const bx = 44 + idx * 318
      c.fillStyle = '#0e1a30'
      c.fillRect(bx, 110, 298, 200)
      c.fillStyle = col as string
      c.fillRect(bx, 110, 298, 5)
      c.font = '800 21px system-ui, sans-serif'
      c.fillText(head as string, bx + 18, 150)
      c.fillStyle = '#cbd5e1'
      c.font = '600 19px system-ui, sans-serif'
      ;(items as string[]).forEach((it, k) => c.fillText(`• ${it}`, bx + 18, 194 + k * 36))
    })

    // curva comparativa limpa na base (sem valores fictícios)
    c.fillStyle = '#0c1629'
    c.fillRect(44, 332, 936, 146)
    c.strokeStyle = 'rgba(148, 163, 184, 0.14)'
    for (let y = 360; y < 465; y += 34) {
      c.beginPath()
      c.moveTo(64, y)
      c.lineTo(960, y)
      c.stroke()
    }
    const drawCurve = (color: string, offset: number, amp: number) => {
      c.strokeStyle = color
      c.lineWidth = 3
      c.beginPath()
      for (let i = 0; i <= 36; i++) {
        const px = 64 + (i * 896) / 36
        const py = 448 - i * 2.1 + Math.sin(i * 0.55 + offset) * amp
        if (i === 0) c.moveTo(px, py)
        else c.lineTo(px, py)
      }
      c.stroke()
    }
    drawCurve('#22d3ee', 0, 14)
    drawCurve('#fbbf24', 1.6, 9)
    drawCurve('#a3e635', 3.1, 11)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Néon de parede contido «DESCANSO» para a sala de jogos. */
function neonSignTexture(text: string) {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 160
  const c = cv.getContext('2d')!
  c.fillStyle = '#070e1c'
  c.fillRect(0, 0, 512, 160)
  c.strokeStyle = 'rgba(34, 211, 238, 0.45)'
  c.lineWidth = 4
  c.strokeRect(12, 12, 488, 136)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.shadowColor = '#22d3ee'
  c.shadowBlur = 24
  c.fillStyle = '#a5f3fc'
  c.font = '800 58px system-ui, -apple-system, sans-serif'
  c.fillText(text, 256, 82)
  c.shadowBlur = 8
  c.fillStyle = '#ffffff'
  c.fillText(text, 256, 82)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Ecrã de consola / jogo retro-futurista para a TV da sala de descanso. */
function gameTvTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 288
  const c = cv.getContext('2d')!
  const sky = c.createLinearGradient(0, 0, 0, 180)
  sky.addColorStop(0, '#0f0c29')
  sky.addColorStop(0.6, '#302b63')
  sky.addColorStop(1, '#c94b7c')
  c.fillStyle = sky
  c.fillRect(0, 0, 512, 180)
  // sol synthwave
  const sun = c.createLinearGradient(0, 62, 0, 162)
  sun.addColorStop(0, '#fde047')
  sun.addColorStop(1, '#f43f5e')
  c.fillStyle = sun
  c.beginPath()
  c.arc(256, 126, 46, 0, Math.PI * 2)
  c.fill()
  // chão perspetiva
  c.fillStyle = '#09071a'
  c.fillRect(0, 178, 512, 110)
  c.strokeStyle = 'rgba(34, 211, 238, 0.55)'
  c.lineWidth = 1.6
  for (let i = -6; i <= 6; i++) {
    c.beginPath()
    c.moveTo(256 + i * 22, 178)
    c.lineTo(256 + i * 95, 288)
    c.stroke()
  }
  for (let y = 190; y < 288; y += 16) {
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(512, y)
    c.stroke()
  }
  c.fillStyle = '#e0f2fe'
  c.font = '800 18px ui-monospace, monospace'
  c.fillText('PAUSA · CONSOLA', 22, 32)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function darkRugMesh(x: number, z: number, w: number, d: number, base: string, accent: string, textures: THREE.Texture[]) {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 256
  const c = cv.getContext('2d')!
  c.fillStyle = base
  c.fillRect(0, 0, 256, 256)
  c.fillStyle = 'rgba(255,255,255,0.035)'
  for (let y = 0; y < 256; y += 4) c.fillRect(0, y, 256, 1.5)
  c.strokeStyle = accent
  c.lineWidth = 5
  c.strokeRect(14, 14, 228, 228)
  c.strokeStyle = 'rgba(255,255,255,0.12)'
  c.lineWidth = 2
  c.strokeRect(26, 26, 204, 204)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  textures.push(tex)
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.018, d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96 }))
  m.position.set(x, 0.01, z)
  m.receiveShadow = true
  return m
}

/* ---------------- mobiliário reutilizável detalhado ---------------- */

function plant(g: THREE.Group, m: Mats, x: number, z: number, tall: boolean, warmPot = false, seed = 1) {
  const p = new THREE.Group()
  const pot = warmPot ? m.potWarm : m.potDark
  if (tall) {
    cyl(p, 0.24, 0.19, 0.46, pot, 0, 0.23, 0, 16)
    cyl(p, 0.25, 0.24, 0.035, m.brass, 0, 0.45, 0, 16)
    cyl(p, 0.21, 0.21, 0.02, m.soil, 0, 0.465, 0, 12)
    cyl(p, 0.03, 0.044, 0.88, m.walnutDeep, 0, 0.88, 0, 10)
    const crowns: [number, number, number, number, THREE.Material][] = [
      [0, 1.48, 0, 0.32, m.leafMid],
      [0.22, 1.34, 0.08, 0.24, m.leafLight],
      [-0.2, 1.4, -0.07, 0.24, m.leafDark],
      [0.05, 1.66, -0.04, 0.2, m.leafLight],
    ]
    for (const [px, py, pz, rad, lm] of crowns) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), lm)
      puff.position.set(px, py, pz)
      puff.scale.set(1.12, 0.84, 1.06)
      puff.castShadow = puff.receiveShadow = true
      p.add(puff)
    }
  } else {
    cyl(p, 0.2, 0.16, 0.34, pot, 0, 0.17, 0, 16)
    cyl(p, 0.18, 0.18, 0.02, m.soil, 0, 0.34, 0, 12)
    const leafGeo = new THREE.SphereGeometry(1, 10, 6)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + seed * 0.4
      const pivot = new THREE.Group()
      pivot.position.y = 0.35
      pivot.rotation.y = a
      const bend = new THREE.Group()
      bend.rotation.x = 0.28 + (i % 3) * 0.24
      pivot.add(bend)
      const len = 0.34 + (i % 4) * 0.07
      const leaf = new THREE.Mesh(leafGeo, i % 3 === 0 ? m.leafDark : i % 3 === 1 ? m.leafMid : m.leafLight)
      leaf.scale.set(0.08, len / 2, 0.013)
      leaf.position.y = len / 2
      leaf.castShadow = true
      bend.add(leaf)
      p.add(pivot)
    }
  }
  p.position.set(x, 0, z)
  g.add(p)
}

function deskLamp(g: THREE.Group, m: Mats, x: number, y: number, z: number) {
  const lg = new THREE.Group()
  cyl(lg, 0.08, 0.09, 0.02, m.matteBlack, 0, 0.01, 0, 16)
  cyl(lg, 0.013, 0.015, 0.34, m.brass, 0, 0.18, 0, 10)
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), m.matteBlack)
  hood.position.set(0, 0.34, 0)
  hood.castShadow = true
  lg.add(hood)
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), m.amberGlow)
  glow.position.set(0, 0.315, 0)
  lg.add(glow)
  lg.position.set(x, y, z)
  g.add(lg)
}

function floorLamp(g: THREE.Group, m: Mats, x: number, z: number, reachX = 0.26, reachZ = -0.22) {
  const lg = new THREE.Group()
  cyl(lg, 0.16, 0.17, 0.04, m.matteBlack, 0, 0.02, 0, 18)
  cyl(lg, 0.13, 0.13, 0.012, m.brass, 0, 0.046, 0, 18)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.045, 0),
    new THREE.Vector3(0, 1.44, 0),
    new THREE.Vector3(reachX * 0.55, 1.72, reachZ * 0.55),
    new THREE.Vector3(reachX, 1.65, reachZ),
  ])
  const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.015, 8, false), m.matteBlack)
  stem.castShadow = true
  lg.add(stem)
  cyl(lg, 0.14, 0.19, 0.22, m.matteBlack, reachX, 1.52, reachZ, 18)
  const inner = new THREE.Mesh(new THREE.CircleGeometry(0.16, 14), m.amberGlow)
  inner.rotation.x = Math.PI / 2
  inner.position.set(reachX, 1.415, reachZ)
  lg.add(inner)
  lg.position.set(x, 0, z)
  g.add(lg)
}

function pendantLamp(g: THREE.Group, m: Mats, x: number, z: number, y = 2.15) {
  cyl(g, 0.006, 0.006, 3.0 - y, m.matteBlack, x, y + (3.0 - y) / 2, z, 6)
  cyl(g, 0.08, 0.22, 0.16, m.brass, x, y - 0.08, z, 20)
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), m.amberGlow)
  glow.position.set(x, y - 0.15, z)
  g.add(glow)
}

function ergoChair(m: Mats, accentMat: THREE.Material) {
  const g = new THREE.Group()
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = box(g, 0.044, 0.03, 0.29, m.matteBlack, Math.sin(a) * 0.145, 0.064, Math.cos(a) * 0.145, 0.008)
    leg.rotation.y = a
    cyl(g, 0.024, 0.024, 0.034, m.matteBlack, Math.sin(a) * 0.285, 0.026, Math.cos(a) * 0.285, 10).rotation.z = Math.PI / 2
  }
  cyl(g, 0.026, 0.03, 0.33, m.steelDark, 0, 0.24, 0, 12)
  box(g, 0.52, 0.032, 0.48, m.matteBlack, 0, 0.42, 0, 0.012)
  box(g, 0.5, 0.075, 0.46, m.sofaDark, 0, 0.465, 0.01, 0.032)
  box(g, 0.06, 0.52, 0.036, m.steelDark, 0, 0.72, -0.26, 0.01)
  const backFrame = box(g, 0.48, 0.54, 0.036, m.matteBlack, 0, 0.82, -0.23, 0.016)
  backFrame.rotation.x = -0.11
  const backMesh = box(g, 0.42, 0.48, 0.042, m.sofaDark, 0, 0.82, -0.224, 0.018)
  backMesh.rotation.x = -0.11
  // friso discreto com a cor do trader
  const trim = box(g, 0.44, 0.035, 0.024, accentMat, 0, 1.07, -0.245, 0.008)
  trim.rotation.x = -0.11
  const headRest = box(g, 0.28, 0.12, 0.044, m.sofaDark, 0, 1.16, -0.255, 0.02)
  headRest.rotation.x = 0.08
  for (const s of [-1, 1]) {
    box(g, 0.036, 0.2, 0.036, m.matteBlack, s * 0.27, 0.56, 0.02, 0.008)
    box(g, 0.065, 0.026, 0.26, m.sofaDark, s * 0.27, 0.67, 0.04, 0.012)
  }
  return g
}

function addMonitor(
  staticG: THREE.Group,
  dynG: THREE.Group,
  m: Mats,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotY: number,
  tex: THREE.CanvasTexture,
  textures: THREE.Texture[],
  screenBucket?: THREE.MeshStandardMaterial[],
) {
  textures.push(tex)
  const frame = new THREE.Group()
  box(frame, w, h, 0.026, m.matteBlack, 0, 0, 0, 0.008)
  box(frame, 0.05, 0.05, 0.08, m.steelDark, 0, 0, -0.05)
  frame.position.set(x, y, z)
  frame.rotation.y = rotY
  staticG.add(frame)

  const sm = new THREE.MeshStandardMaterial({
    color: '#08101c',
    roughness: 0.22,
    metalness: 0.1,
    emissive: '#ffffff',
    emissiveMap: tex,
    emissiveIntensity: 1.05,
  })
  sm.userData.board = true
  screenBucket?.push(sm)
  const scrWrap = new THREE.Group()
  scrWrap.position.set(x, y, z)
  scrWrap.rotation.y = rotY
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.028, h - 0.032), sm)
  scr.position.set(0, 0, 0.015)
  scrWrap.add(scr)
  dynG.add(scrWrap)
}

function addPlaque(staticG: THREE.Group, dynG: THREE.Group, m: Mats, x: number, y: number, z: number, w: number, h: number, rotY: number, tex: THREE.CanvasTexture, textures: THREE.Texture[]) {
  textures.push(tex)
  const f = new THREE.Group()
  box(f, w + 0.04, h + 0.04, 0.024, m.brass, 0, 0, 0, 0.006)
  f.position.set(x, y, z)
  f.rotation.y = rotY
  staticG.add(f)

  const p = new THREE.Group()
  p.position.set(x, y, z)
  p.rotation.y = rotY
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))
  mesh.position.set(0, 0, 0.014)
  mesh.userData.board = true
  p.add(mesh)
  dynG.add(p)
}

function addBookshelf(g: THREE.Group, m: Mats, x: number, z: number, d: number, rotY = 0) {
  const sg = new THREE.Group()
  const w = 0.46
  const h = 1.92
  box(sg, w, h, 0.035, m.walnutDeep, 0, h / 2, -d / 2 + 0.02)
  box(sg, w, h, 0.035, m.walnutDeep, 0, h / 2, d / 2 - 0.02)
  box(sg, 0.025, h, d, m.walnutDeep, w / 2 - 0.015, h / 2, 0)
  for (const sy of [0.1, 0.52, 0.94, 1.36, 1.78]) {
    box(sg, w - 0.02, 0.032, d, m.walnut, 0, sy, 0, 0.006)
  }
  // livros coloridos com geometria colorida por vértice
  const bookCols = ['#1e3a5f', '#7c2d12', '#14532d', '#581c87', '#92400e', '#334155', '#0e7490']
  for (const [rowIdx, sy] of [0.54, 0.96, 1.38].entries()) {
    let bz = -d / 2 + 0.14
    for (let i = 0; i < 11; i++) {
      const bt = 0.04 + ((i + rowIdx) % 3) * 0.016
      const bh = 0.22 + ((i * 5 + rowIdx) % 4) * 0.03
      if (bz + bt > d / 2 - 0.18) break
      const geo = new THREE.BoxGeometry(0.24, bh, bt)
      const col = new THREE.Color(bookCols[(i + rowIdx * 2) % bookCols.length])
      const colors = new Float32Array(geo.attributes.position.count * 3)
      for (let k = 0; k < geo.attributes.position.count; k++) {
        colors[k * 3] = col.r
        colors[k * 3 + 1] = col.g
        colors[k * 3 + 2] = col.b
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      const bm = new THREE.Mesh(geo, m.books)
      bm.position.set(-0.04, sy + bh / 2, bz + bt / 2)
      bm.castShadow = bm.receiveShadow = true
      sg.add(bm)
      bz += bt + 0.014
    }
  }
  // globo em latão na prateleira de cima
  cyl(sg, 0.06, 0.07, 0.02, m.brass, -0.02, 1.81, 0.2, 12)
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), m.brass)
  globe.position.set(-0.02, 1.94, 0.2)
  sg.add(globe)
  sg.position.set(x, 0, z)
  sg.rotation.y = rotY
  g.add(sg)
}

/* ---------------- estrutura base: chão e paredes ---------------- */

function buildFloors(g: THREE.Group, m: Mats) {
  const slab = new THREE.Mesh(
    new RoundedBoxGeometry(TD_FLOOR.maxX - TD_FLOOR.minX + 0.8, 0.36, TD_FLOOR.maxZ - TD_FLOOR.minZ + 0.8, 2, 0.06),
    m.slab,
  )
  slab.position.set(0, -0.185, 0)
  slab.receiveShadow = true
  g.add(slab)

  const plank = 1.45
  const addFloor = (mat: THREE.MeshStandardMaterial, x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0
    const d = z1 - z0
    const geo = new THREE.PlaneGeometry(w, d)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / plank), uv.getY(i) * (d / plank))
    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set((x0 + x1) / 2, 0.001, (z0 + z1) / 2)
    mesh.receiveShadow = true
    g.add(mesh)
  }
  for (const [id, r] of Object.entries(TD_ROOMS) as [TradingRoomId, (typeof TD_ROOMS)[TradingRoomId]][]) {
    addFloor(m.floor[id], r.x0, r.x1, r.z0, r.z1)
  }
  addFloor(m.floor.corridor, TD_FLOOR.minX, TD_FLOOR.maxX, -1, 1)

  // frisos discretos luminosos no corredor dark (guiam do elevador aos gabinetes)
  box(g, TD_FLOOR.maxX - TD_FLOOR.minX - 1.4, 0.008, 0.024, m.cyanGlow, 0.4, 0.005, -0.84)
  box(g, TD_FLOOR.maxX - TD_FLOOR.minX - 1.4, 0.008, 0.024, m.cyanGlow, 0.4, 0.005, 0.84)
}

function buildWalls(g: THREE.Group, dynG: THREE.Group, m: Mats) {
  const DOOR = 1.6
  const seg = (x0: number, z0: number, x1: number, z1: number, glass: boolean, height = WALL_H) => {
    const horiz = Math.abs(z0 - z1) < 1e-6
    const len = horiz ? Math.abs(x1 - x0) : Math.abs(z1 - z0)
    if (len < 0.05) return
    const w = horiz ? len : WALL_T
    const d = horiz ? WALL_T : len
    const cx = (x0 + x1) / 2
    const cz = (z0 + z1) / 2
    if (glass) {
      box(g, horiz ? w : 0.06, 0.05, horiz ? 0.06 : d, m.matteBlack, cx, 0.025, cz)
      const pane = box(g, horiz ? w : 0.02, WALL_H - 0.08, horiz ? 0.02 : d, m.glassSmoked, cx, WALL_H / 2, cz)
      pane.castShadow = false
      box(g, horiz ? w : 0.05, 0.032, horiz ? 0.05 : d, m.matteBlack, cx, WALL_H - 0.016, cz)
      return
    }
    box(g, w, height, d, m.wall, cx, height / 2, cz)
    box(g, w + (horiz ? 0 : 0.02), 0.034, d + (horiz ? 0.02 : 0), m.trim, cx, height + 0.017, cz)
    box(g, w + (horiz ? 0 : 0.03), 0.09, d + (horiz ? 0.03 : 0), m.base, cx, 0.045, cz)
  }

  const done = new Set<string>()
  for (const [id, r] of Object.entries(TD_ROOMS) as [TradingRoomId, (typeof TD_ROOMS)[TradingRoomId]][]) {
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
      const glass = id === 'reunioes' && horiz && Math.abs(z0 - 1) < 1e-6
      const hasDoor = horiz && Math.abs(z0 - r.door.z) < 0.01 && r.door.x > x0 && r.door.x < x1
      if (hasDoor) {
        seg(x0, z0, r.door.x - DOOR / 2, z1, glass)
        seg(r.door.x + DOOR / 2, z0, x1, z1, glass)
        for (const s of [-1, 1]) box(g, 0.06, WALL_H + 0.02, WALL_T + 0.04, m.brass, r.door.x + (s * DOOR) / 2, (WALL_H + 0.02) / 2, z0)
      } else if (id === 'mauricio' && !horiz && x0 === r.x0) {
        // parede oeste do Maurício com vão real para a janela panorâmica de cidade à noite
        const winZ0 = -7.0
        const winZ1 = -1.8
        const sillY = 0.86
        const topY = 2.08
        const h = BACK_WALL_H
        seg(x0, z0, x0, winZ0, false, h)
        seg(x0, winZ1, x0, z1, false, h)
        box(g, WALL_T, sillY, winZ1 - winZ0, m.wall, x0, sillY / 2, (winZ0 + winZ1) / 2)
        box(g, WALL_T + 0.03, 0.09, winZ1 - winZ0, m.base, x0, 0.045, (winZ0 + winZ1) / 2)
        const lintelH = h - topY
        box(g, WALL_T, lintelH, winZ1 - winZ0, m.wall, x0, topY + lintelH / 2, (winZ0 + winZ1) / 2)
        box(g, WALL_T + 0.02, 0.034, winZ1 - winZ0, m.trim, x0, h + 0.017, (winZ0 + winZ1) / 2)
        // caixilho + peitoril + vista noturna
        const winD = winZ1 - winZ0
        const winH = topY - sillY
        const cy = (sillY + topY) / 2
        const cz = (winZ0 + winZ1) / 2
        box(g, 0.24, 0.044, winD + 0.12, m.stone, x0 + 0.05, sillY - 0.01, cz, 0.008)
        for (let i = 0; i <= 4; i++) box(g, 0.06, winH, 0.035, m.matteBlack, x0, cy, winZ0 + (winD * i) / 4)
        const cityTex = nightCityTexture(1024, 256, 401)
        m.tex.push(cityTex)
        const vista = new THREE.Mesh(new THREE.PlaneGeometry(winD, winH), new THREE.MeshBasicMaterial({ map: cityTex, toneMapped: false }))
        vista.rotation.y = Math.PI / 2
        vista.position.set(x0 - 0.048, cy, cz)
        vista.userData.board = true
        dynG.add(vista)
        box(g, 0.016, winH + 0.04, winD + 0.04, m.wall, x0 - 0.064, cy, cz)
      } else {
        // paredes do fundo (z=-8) altas para janelas noturnas e quadros; paredes oeste de descanso, cozinha e reuniões altas para TV, armários e ecrã
        const tallNorth = horiz && z0 === -8
        const tallWestSplit =
          !horiz && ((id === 'descanso' && x0 === -14) || (id === 'cozinha' && x0 === -4) || (id === 'reunioes' && x0 === 3))
        const h = tallNorth ? BACK_WALL_H : tallWestSplit ? 2.1 : WALL_H
        seg(x0, z0, x1, z1, glass, h)
      }
    }
  }
}

/* ---------------- escritório do Maurício (Coordenador — maior e mais detalhado) ---------------- */

function buildMauricioOffice(g: THREE.Group, dynG: THREE.Group, m: Mats, screenBucket: THREE.MeshStandardMaterial[]) {
  // tapetes
  g.add(darkRugMesh(-8.1, -5.85, 3.9, 2.9, '#192233', '#c89b54', m.tex))
  g.add(darkRugMesh(-12.45, -3.45, 2.55, 3.05, '#1b2436', '#9c5f38', m.tex))

  // painel acústico ripado em nogueira atrás da secretária + luz LED âmbar/dourada
  const awX = -8.05
  box(g, 3.7, 2.0, 0.024, m.feltDark, awX, 1.1, -7.9)
  for (let i = 0; i < 25; i++) {
    const sx = awX - 1.77 + (i * 3.54) / 24
    box(g, 0.06, 2.0, 0.042, m.walnut, sx, 1.1, -7.878)
  }
  box(g, 3.6, 0.024, 0.03, m.amberGlow, awX, 2.12, -7.865)

  // placa arquitetónica de nome + cargo
  addPlaque(g, dynG, m, -8.1, 1.88, -7.83, 1.38, 0.36, 0, plaqueTexture('MAURÍCIO', 'COORDENADOR · TRADING FLOOR', '#fbbf24'), m.tex)

  // quadro de estratégia & prop firms na parede norte-oeste + luz de galeria em latão
  const sbX = -11.9
  const sbTex = strategyBoardTexture('boss')
  m.tex.push(sbTex)
  box(g, 2.66, 1.32, 0.055, m.walnut, sbX, 1.48, -7.9, 0.01)
  const sbMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.54, 1.2), new THREE.MeshBasicMaterial({ map: sbTex, toneMapped: false }))
  sbMesh.position.set(sbX, 1.48, -7.868)
  sbMesh.userData.board = true
  dynG.add(sbMesh)
  for (const dx of [-0.5, 0.5]) box(g, 0.024, 0.024, 0.14, m.brass, sbX + dx, 2.17, -7.84)
  cyl(g, 0.016, 0.016, 1.42, m.brass, sbX, 2.17, -7.77, 10).rotation.z = Math.PI / 2
  box(g, 1.34, 0.012, 0.016, m.amberGlow, sbX, 2.156, -7.77)

  // secretária executiva em L (nogueira escura + pés aço preto com ponteira em latão)
  box(g, 2.9, 0.052, 0.94, m.walnut, -8.2, 0.745, -6.45, 0.012)
  box(g, 0.82, 0.052, 2.34, m.walnut, -6.34, 0.745, -5.75, 0.012)
  for (const [lx, lz] of [[-9.52, -6.82], [-9.52, -6.08], [-6.02, -6.82], [-6.02, -4.68], [-6.66, -4.68]]) {
    box(g, 0.046, 0.69, 0.046, m.matteBlack, lx, 0.375, lz)
    box(g, 0.048, 0.03, 0.048, m.brass, lx, 0.015, lz)
  }
  // tapete, teclado mecânico, rato, bloco, chávena
  box(g, 1.32, 0.008, 0.44, m.feltDark, -8.2, 0.775, -6.22, 0.004)
  box(g, 0.44, 0.018, 0.14, m.matteBlack, -8.24, 0.788, -6.2, 0.005)
  box(g, 0.06, 0.024, 0.1, m.matteBlack, -7.88, 0.788, -6.18, 0.012)
  cyl(g, 0.038, 0.034, 0.08, m.brass, -6.4, 0.81, -5.65, 14)

  // 6 ecrãs em torre curva 3×2 (comando executivo de mercados e prop firms)
  cyl(g, 0.028, 0.032, 0.92, m.matteBlack, -8.2, 1.21, -6.82, 12)
  box(g, 2.15, 0.028, 0.028, m.steelDark, -8.2, 1.12, -6.78)
  box(g, 2.15, 0.028, 0.028, m.steelDark, -8.2, 1.54, -6.78)
  const screensCfg: { x: number; y: number; rot: number; title: string; mode: 'candles' | 'risk' | 'overview'; accent: string; seed: number }[] = [
    { x: -9.02, y: 1.12, rot: 0.18, title: 'NQ · 5M FUTURES', mode: 'candles', accent: '#22d3ee', seed: 11 },
    { x: -8.2, y: 1.12, rot: 0, title: 'ES · INTRADAY', mode: 'candles', accent: '#fbbf24', seed: 22 },
    { x: -7.38, y: 1.12, rot: -0.18, title: 'PROP FIRM RULES', mode: 'risk', accent: '#f472b6', seed: 33 },
    { x: -9.02, y: 1.54, rot: 0.18, title: 'SESSÃO NY · FLUXO', mode: 'candles', accent: '#a3e635', seed: 44 },
    { x: -8.2, y: 1.54, rot: 0, title: 'PAINEL COORDENAÇÃO', mode: 'overview', accent: '#fbbf24', seed: 55 },
    { x: -7.38, y: 1.54, rot: -0.18, title: 'RISCO & LIMITES', mode: 'risk', accent: '#22d3ee', seed: 66 },
  ]
  for (const s of screensCfg) {
    addMonitor(
      g,
      dynG,
      m,
      s.x,
      s.y,
      -6.72 + Math.abs(s.rot) * 0.25,
      0.76,
      0.38,
      s.rot,
      tradingChartTexture({ title: s.title, accent: s.accent, mode: s.mode, seed: s.seed }),
      m.tex,
      screenBucket,
    )
  }
  deskLamp(g, m, -9.45, 0.77, -6.58)

  // sofá executivo sob a janela noturna + mesa de centro em nogueira/vidro fumado + candeeiro de pé
  const sfX = -13.18
  const sfZ = -3.45
  box(g, 0.92, 0.11, 2.26, m.walnut, sfX, 0.155, sfZ, 0.015)
  for (let i = -1; i <= 1; i++) {
    box(g, 0.76, 0.16, 0.64, m.sofaDark, sfX + 0.06, 0.29, sfZ + i * 0.67, 0.05)
    const back = box(g, 0.2, 0.42, 0.64, m.sofaDark, sfX - 0.32, 0.56, sfZ + i * 0.67, 0.055)
    back.rotation.z = 0.12
  }
  box(g, 0.14, 0.58, 2.3, m.sofaDark, sfX - 0.41, 0.48, sfZ, 0.04)
  for (const sz of [-1, 1]) box(g, 0.94, 0.48, 0.16, m.sofaDark, sfX, 0.42, sfZ + sz * 1.07, 0.04)
  box(g, 0.11, 0.28, 0.32, m.cognac, sfX - 0.12, 0.49, sfZ - 0.76, 0.04).rotation.set(0.16, 0.24, 0.16)
  box(g, 0.11, 0.28, 0.32, m.goldAccent, sfX - 0.12, 0.49, sfZ + 0.76, 0.04).rotation.set(-0.16, -0.24, 0.16)
  // mesa de apoio
  box(g, 0.66, 0.04, 1.2, m.walnut, -11.78, 0.39, sfZ, 0.01)
  for (const dx of [-0.26, 0.26]) for (const dz of [-0.48, 0.48]) box(g, 0.028, 0.37, 0.028, m.matteBlack, -11.78 + dx, 0.19, sfZ + dz)
  floorLamp(g, m, -13.38, -1.68, 0.3, -0.24)

  // estante executiva na parede este
  addBookshelf(g, m, -5.85, -2.55, 2.05, 0)

  // plantas
  plant(g, m, -13.4, -7.35, true, false, 1)
  plant(g, m, -13.35, -5.45, false, false, 2)
  plant(g, m, -6.15, -1.45, false, true, 3)
}

/* ---------------- escritórios individuais dos 3 traders (Rafael, Inês, Tomás) ---------------- */

function buildTraderOffice(
  g: THREE.Group,
  dynG: THREE.Group,
  m: Mats,
  cfg: {
    cx: number
    x0: number
    x1: number
    name: string
    role: string
    accent: string
    accentMat: THREE.Material
    mode: 'rafael' | 'ines' | 'tomas'
    seed: number
    screenBucket: THREE.MeshStandardMaterial[]
  },
) {
  const { cx, x0, x1 } = cfg
  // tapete escuro com debrum da cor do trader
  g.add(darkRugMesh(cx, -5.45, 3.5, 2.9, '#141d2e', cfg.accent, m.tex))

  // janela noturna da cidade na parede norte + caixilho preto fino
  const winW = 2.9
  const winH = 1.06
  box(g, winW + 0.12, winH + 0.1, 0.06, m.matteBlack, cx, 1.48, -7.91, 0.008)
  const cityTex = nightCityTexture(512, 192, cfg.seed * 31)
  m.tex.push(cityTex)
  const cityMesh = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), new THREE.MeshBasicMaterial({ map: cityTex, toneMapped: false }))
  cityMesh.position.set(cx, 1.48, -7.875)
  cityMesh.userData.board = true
  dynG.add(cityMesh)
  for (const mx of [-winW / 4, winW / 4]) box(g, 0.025, winH, 0.04, m.matteBlack, cx + mx, 1.48, -7.87)

  // placa arquitetónica nome + cargo à esquerda da janela
  addPlaque(g, dynG, m, x0 + 1.02, 1.56, -7.88, 1.32, 0.35, 0, plaqueTexture(cfg.name.toUpperCase(), cfg.role.toUpperCase(), cfg.accent), m.tex)

  // quadro de apoio à direita da janela
  const chartKind = cfg.mode === 'rafael' ? 'candles' : cfg.mode === 'ines' ? 'risk' : 'overview'
  const wallChart = tradingChartTexture({
    title: cfg.mode === 'rafael' ? 'ESTRUTURA NQ · ES' : cfg.mode === 'ines' ? 'MATRIZ PROP FIRMS' : 'MOTOR BACKTEST',
    accent: cfg.accent,
    mode: chartKind,
    seed: cfg.seed + 77,
  })
  addPlaque(g, dynG, m, x1 - 1.02, 1.52, -7.88, 1.24, 0.72, 0, wallChart, m.tex)

  // secretária dark walnut + aço preto + LED discreto na aresta traseira
  box(g, 2.55, 0.05, 0.9, m.walnut, cx, 0.745, -6.2, 0.012)
  for (const dx of [-1.14, 1.14]) {
    for (const dz of [-0.34, 0.34]) {
      box(g, 0.042, 0.69, 0.042, m.matteBlack, cx + dx, 0.375, -6.2 + dz)
      box(g, 0.044, 0.026, 0.044, m.brass, cx + dx, 0.013, -6.2 + dz)
    }
  }
  box(g, 1.22, 0.008, 0.42, m.feltDark, cx, 0.774, -5.98, 0.004)
  box(g, 0.4, 0.016, 0.13, m.matteBlack, cx - 0.04, 0.786, -5.96, 0.005)
  box(g, 0.058, 0.022, 0.095, m.matteBlack, cx + 0.28, 0.786, -5.95, 0.012)
  // objeto pessoal na secretária com a cor do trader (chávena / garrafa + bloco)
  cyl(g, 0.036, 0.032, 0.08, cfg.accentMat, cx + 0.88, 0.81, -5.92, 14)
  box(g, 0.2, 0.02, 0.26, cfg.accentMat, cx - 0.86, 0.782, -5.95, 0.004)
  deskLamp(g, m, cx - 1.05, 0.77, -6.38)

  // ecrãs distintos por função
  cyl(g, 0.022, 0.026, 0.56, m.matteBlack, cx, 1.04, -6.54, 10)
  if (cfg.mode === 'rafael') {
    // Rafael: 4 ecrãs (3 em curva + 1 superior de sessão NQ/ES)
    addMonitor(g, dynG, m, cx - 0.74, 1.12, -6.42, 0.7, 0.38, 0.2, tradingChartTexture({ title: 'NQ · 1M', accent: '#22d3ee', mode: 'candles', seed: 101 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx, 1.12, -6.48, 0.76, 0.4, 0, tradingChartTexture({ title: 'NQ · 5M NY', accent: '#22d3ee', mode: 'candles', seed: 102 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx + 0.74, 1.12, -6.42, 0.7, 0.38, -0.2, tradingChartTexture({ title: 'ES · 5M', accent: '#38bdf8', mode: 'candles', seed: 103 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx, 1.54, -6.5, 0.92, 0.32, 0, tradingChartTexture({ title: 'SESSÃO NOVA IORQUE · ÍNDICES', accent: '#22d3ee', mode: 'overview', seed: 104 }), m.tex, cfg.screenBucket)
  } else if (cfg.mode === 'ines') {
    // Inês: 3 ecrãs (2 panorâmicos + 1 vertical de regras & drawdown)
    addMonitor(g, dynG, m, cx - 0.58, 1.14, -6.44, 0.78, 0.42, 0.14, tradingChartTexture({ title: 'CONTROLO DRAWDOWN', accent: '#f472b6', mode: 'risk', seed: 201 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx + 0.22, 1.14, -6.46, 0.74, 0.42, -0.06, tradingChartTexture({ title: 'CONSISTÊNCIA & RISCO', accent: '#f472b6', mode: 'overview', seed: 202 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx + 0.84, 1.2, -6.38, 0.36, 0.58, -0.24, tradingChartTexture({ title: 'PROP CHECKLIST', accent: '#f472b6', mode: 'risk', seed: 203, vertical: true }), m.tex, cfg.screenBucket)
  } else {
    // Tomás: 3 ecrãs (2 largos + 1 vertical de código/validação) + colunas de estúdio
    addMonitor(g, dynG, m, cx - 0.58, 1.14, -6.44, 0.78, 0.42, 0.14, tradingChartTexture({ title: 'BACKTEST · HISTÓRICO', accent: '#a3e635', mode: 'candles', seed: 301 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx + 0.22, 1.14, -6.46, 0.74, 0.42, -0.06, tradingChartTexture({ title: 'VALIDAÇÃO ESTATÍSTICA', accent: '#a3e635', mode: 'overview', seed: 302 }), m.tex, cfg.screenBucket)
    addMonitor(g, dynG, m, cx + 0.84, 1.2, -6.38, 0.36, 0.58, -0.24, tradingChartTexture({ title: 'SCRIPT BACKTEST', accent: '#a3e635', mode: 'code', seed: 303, vertical: true }), m.tex, cfg.screenBucket)
    for (const sx of [-1.05, 1.05]) box(g, 0.14, 0.22, 0.16, m.matteBlack, cx + sx, 0.88, -6.12, 0.012)
  }

  // mobiliário lateral distinto por gabinete
  if (cfg.mode === 'tomas') {
    // rack compacto de computação / backtesting na parede este
    box(g, 0.62, 1.62, 1.35, m.matteBlack, x1 - 0.44, 0.81, -4.6, 0.02)
    for (let i = 0; i < 6; i++) {
      box(g, 0.02, 0.14, 1.12, m.steelDark, x1 - 0.76, 0.28 + i * 0.22, -4.6)
      box(g, 0.024, 0.022, 0.08, i % 2 === 0 ? m.limeLed : m.cyanGlow, x1 - 0.765, 0.28 + i * 0.22, -4.15)
    }
    floorLamp(g, m, x0 + 0.55, -2.0, 0.2, -0.18)
    plant(g, m, x0 + 0.6, -7.25, true, false, cfg.seed)
    plant(g, m, x1 - 0.65, -1.65, false, false, cfg.seed + 5)
  } else if (cfg.mode === 'ines') {
    // aparador editorial + pastas de prop firms na parede este
    box(g, 0.48, 0.72, 1.85, m.walnut, x1 - 0.38, 0.38, -4.2, 0.015)
    box(g, 0.5, 0.036, 1.88, m.stone, x1 - 0.38, 0.76, -4.2, 0.008)
    for (let i = 0; i < 4; i++) box(g, 0.24, 0.3, 0.07, i % 2 ? cfg.accentMat : m.steelDark, x1 - 0.38, 0.93, -4.75 + i * 0.1)
    floorLamp(g, m, x1 - 0.55, -1.75, -0.22, -0.2)
    plant(g, m, x0 + 0.6, -7.25, true, true, cfg.seed)
    plant(g, m, x0 + 0.65, -1.65, false, true, cfg.seed + 4)
  } else {
    // aparador do Rafael na parede oeste com suporte de auscultadores
    box(g, 0.48, 0.72, 1.85, m.walnutDeep, x0 + 0.38, 0.38, -4.2, 0.015)
    box(g, 0.5, 0.036, 1.88, m.stone, x0 + 0.38, 0.76, -4.2, 0.008)
    cyl(g, 0.05, 0.06, 0.24, m.brass, x0 + 0.38, 0.9, -4.5, 10)
    floorLamp(g, m, x0 + 0.55, -1.75, 0.22, -0.2)
    plant(g, m, x0 + 0.6, -7.25, true, false, cfg.seed)
    plant(g, m, x1 - 0.6, -1.65, false, false, cfg.seed + 3)
  }
}

/* ---------------- sala de descanso com jogos ---------------- */

function buildLoungeRoom(g: THREE.Group, dynG: THREE.Group, m: Mats) {
  g.add(darkRugMesh(-11.4, 4.9, 4.2, 4.4, '#162033', '#38bdf8', m.tex))

  // néon contido «DESCANSO» na parede oeste
  const neonTex = neonSignTexture('DESCANSO')
  m.tex.push(neonTex)
  box(g, 0.05, 0.54, 1.66, m.matteBlack, -13.9, 1.62, 2.35, 0.015)
  const neonMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.46), new THREE.MeshBasicMaterial({ map: neonTex, toneMapped: false }))
  neonMesh.rotation.y = Math.PI / 2
  neonMesh.position.set(-13.868, 1.62, 2.35)
  neonMesh.userData.board = true
  dynG.add(neonMesh)

  // móvel TV + TV grande + consola na parede oeste (virada para +X)
  box(g, 0.52, 0.46, 2.5, m.walnut, -13.62, 0.24, 5.1, 0.015)
  box(g, 0.06, 1.18, 2.04, m.matteBlack, -13.78, 1.18, 5.1, 0.015)
  const tvTex = gameTvTexture()
  m.tex.push(tvTex)
  const tvMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.94, 1.08), new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false }))
  tvMesh.rotation.y = Math.PI / 2
  tvMesh.position.set(-13.745, 1.18, 5.1)
  tvMesh.userData.board = true
  dynG.add(tvMesh)
  // consola vertical + LED ciano
  box(g, 0.22, 0.34, 0.1, m.ceramic, -13.56, 0.64, 4.15, 0.01)
  box(g, 0.23, 0.3, 0.02, m.cyanGlow, -13.56, 0.64, 4.15)

  // sofá confortável virado para a TV (-X)
  const sx = -10.35
  const sz = 5.1
  box(g, 0.96, 0.2, 3.1, m.sofaBlue, sx, 0.18, sz, 0.05)
  for (let i = -1; i <= 1; i++) {
    box(g, 0.78, 0.16, 0.92, m.sofaBlue, sx - 0.06, 0.35, sz + i * 0.95, 0.06)
    const back = box(g, 0.22, 0.44, 0.92, m.sofaBlue, sx + 0.32, 0.62, sz + i * 0.95, 0.07)
    back.rotation.z = -0.14
  }
  for (const dz of [-1.52, 1.52]) box(g, 0.96, 0.54, 0.18, m.sofaBlue, sx, 0.38, sz + dz, 0.05)
  // mesa baixa + 2 comandos de consola
  box(g, 0.72, 0.04, 1.4, m.walnut, -11.75, 0.38, sz, 0.012)
  for (const dx of [-0.28, 0.28]) for (const dz of [-0.55, 0.55]) box(g, 0.03, 0.36, 0.03, m.matteBlack, -11.75 + dx, 0.18, sz + dz)
  for (const gz of [-0.25, 0.22]) box(g, 0.12, 0.028, 0.16, m.matteBlack, -11.72, 0.415, sz + gz, 0.01)

  // 2 pufes coloridos
  cyl(g, 0.38, 0.4, 0.38, m.poufPetrol, -11.35, 0.19, 2.55, 22)
  cyl(g, 0.36, 0.38, 0.36, m.poufAmber, -11.75, 0.18, 7.05, 22)

  // mesa de ping-pong detalhada (tampo azul-petróleo mate, linhas brancas, rede, pés inclinados, raquetes e bola)
  const px = -6.3
  const pz = 4.9
  const pw = 1.52
  const pd = 2.66
  box(g, pw, 0.045, pd, m.pingPongTop, px, 0.76, pz, 0.008)
  box(g, pw + 0.02, 0.06, 0.03, m.matteBlack, px, 0.75, pz - pd / 2)
  box(g, pw + 0.02, 0.06, 0.03, m.matteBlack, px, 0.75, pz + pd / 2)
  // linhas brancas do campo
  box(g, pw - 0.06, 0.004, 0.025, m.pingPongLine, px, 0.784, pz - pd / 2 + 0.05)
  box(g, pw - 0.06, 0.004, 0.025, m.pingPongLine, px, 0.784, pz + pd / 2 - 0.05)
  box(g, 0.025, 0.004, pd - 0.08, m.pingPongLine, px - pw / 2 + 0.05, 0.784, pz)
  box(g, 0.025, 0.004, pd - 0.08, m.pingPongLine, px + pw / 2 - 0.05, 0.784, pz)
  box(g, 0.018, 0.004, pd - 0.1, m.pingPongLine, px, 0.784, pz)
  // rede e postes
  box(g, pw + 0.12, 0.15, 0.012, m.pingPongNet, px, 0.855, pz)
  box(g, pw + 0.12, 0.016, 0.016, m.pingPongLine, px, 0.93, pz)
  for (const sx2 of [-1, 1]) cyl(g, 0.014, 0.014, 0.18, m.matteBlack, px + sx2 * (pw / 2 + 0.06), 0.85, pz, 8)
  // estrutura inferior
  for (const dx of [-0.56, 0.56]) {
    for (const dz of [-0.92, 0.92]) {
      box(g, 0.04, 0.74, 0.04, m.matteBlack, px + dx, 0.37, pz + dz)
    }
    box(g, 0.035, 0.035, 1.84, m.matteBlack, px + dx, 0.24, pz)
  }
  // 2 raquetes + bola
  for (const [rx, rz, rot] of [[px - 0.25, pz - 0.95, 0.4], [px + 0.28, pz + 0.92, -0.5]] as const) {
    const pad = new THREE.Group()
    cyl(pad, 0.085, 0.085, 0.014, m.paddleRed, 0, 0.007, 0, 14)
    box(pad, 0.028, 0.014, 0.11, m.walnut, 0, 0.007, 0.11, 0.004)
    pad.position.set(rx, 0.784, rz)
    pad.rotation.y = rot
    g.add(pad)
  }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), m.whiteBall)
  ball.position.set(px + 0.12, 0.805, pz - 0.35)
  g.add(ball)

  pendantLamp(g, m, px, pz, 2.2)
  plant(g, m, -13.3, 7.35, true, false, 14)
  plant(g, m, -4.65, 7.35, false, true, 15)
}

/* ---------------- cozinha ---------------- */

function buildKitchenRoom(g: THREE.Group, dynG: THREE.Group, m: Mats) {
  addPlaque(g, dynG, m, -3.88, 1.88, 6.75, 1.15, 0.3, Math.PI / 2, plaqueTexture('COZINHA', 'CAFÉ & PAUSA', '#f59e0b'), m.tex)

  // frigorífico duplo em aço escovado (x=-3.55, z=2.1)
  box(g, 0.76, 1.88, 0.96, m.brushedSteel, -3.55, 0.94, 2.1, 0.025)
  box(g, 0.02, 1.76, 0.016, m.matteBlack, -3.16, 0.94, 2.1)
  for (const dz of [-0.07, 0.07]) box(g, 0.025, 0.56, 0.022, m.chrome, -3.14, 1.12, 2.1 + dz, 0.006)
  // dispensador de água/gelo
  box(g, 0.04, 0.28, 0.18, m.matteBlack, -3.16, 1.16, 1.84, 0.006)

  // bancada principal em pedra escura + armários grafite + lava-loiça + máquina de café espresso
  box(g, 0.68, 0.88, 4.4, m.matteBlack, -3.58, 0.44, 5.05, 0.015)
  box(g, 0.72, 0.048, 4.46, m.stone, -3.56, 0.905, 5.05, 0.01)
  // armários superiores + fita LED quente por baixo
  box(g, 0.36, 0.58, 2.8, m.walnutDeep, -3.74, 1.66, 4.45, 0.012)
  box(g, 0.04, 0.016, 2.65, m.amberGlow, -3.6, 1.36, 4.45)

  // máquina de café espresso preta & inox + chávenas
  const cz = 4.45
  box(g, 0.38, 0.38, 0.44, m.matteBlack, -3.52, 1.12, cz, 0.02)
  box(g, 0.12, 0.036, 0.36, m.chrome, -3.32, 0.95, cz, 0.006)
  cyl(g, 0.042, 0.042, 0.06, m.chrome, -3.32, 1.16, cz, 12)
  box(g, 0.016, 0.02, 0.04, m.amberGlow, -3.32, 1.24, cz + 0.12)
  for (let i = 0; i < 4; i++) cyl(g, 0.034, 0.03, 0.06, m.ceramic, -3.48, 0.96, 5.0 + i * 0.11, 12)

  // lava-loiça em aço + torneira curva
  box(g, 0.44, 0.02, 0.62, m.steelDark, -3.52, 0.935, 6.15, 0.005)
  cyl(g, 0.014, 0.016, 0.24, m.chrome, -3.74, 1.05, 6.15, 10)
  box(g, 0.14, 0.018, 0.018, m.chrome, -3.67, 1.16, 6.15, 0.006)

  // mesa alta / ilha com tampo em nogueira + 4 bancos altos + 2 pendentes em latão
  const ix = 0.45
  const iz = 5.15
  box(g, 2.2, 0.055, 1.05, m.walnut, ix, 0.92, iz, 0.015)
  for (const dx of [-0.95, 0.95]) {
    box(g, 0.05, 0.89, 0.85, m.matteBlack, ix + dx, 0.45, iz)
    box(g, 0.04, 0.04, 0.85, m.brass, ix + dx, 0.02, iz)
  }
  for (const dx of [-0.58, 0.58]) {
    for (const dz of [-0.74, 0.74]) {
      cyl(g, 0.19, 0.19, 0.065, m.cognac, ix + dx, 0.66, iz + dz, 18)
      cyl(g, 0.026, 0.028, 0.62, m.matteBlack, ix + dx, 0.33, iz + dz, 10)
      cyl(g, 0.18, 0.2, 0.025, m.matteBlack, ix + dx, 0.015, iz + dz, 18)
    }
  }
  pendantLamp(g, m, ix - 0.55, iz, 2.08)
  pendantLamp(g, m, ix + 0.55, iz, 2.08)
  plant(g, m, 2.35, 7.3, false, false, 21)
}

/* ---------------- sala de reuniões pós-teste ---------------- */

function buildMeetingRoom(g: THREE.Group, dynG: THREE.Group, m: Mats) {
  // ecrã grande de resultados pós-teste na parede oeste (virado para +X, diretamente para a câmara!)
  box(g, 0.46, 0.46, 3.0, m.walnut, 3.32, 0.23, 3.3, 0.015)
  box(g, 0.07, 1.48, 2.94, m.matteBlack, 3.12, 1.32, 3.3, 0.015)
  const meetTex = strategyBoardTexture('meeting')
  m.tex.push(meetTex)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.82, 1.36), new THREE.MeshBasicMaterial({ map: meetTex, toneMapped: false }))
  screen.rotation.y = Math.PI / 2
  screen.position.set(3.162, 1.32, 3.3)
  screen.userData.board = true
  dynG.add(screen)

  // quadro branco de estratégia ao lado do ecrã na mesma parede oeste
  box(g, 0.05, 1.18, 2.26, m.steelDark, 3.12, 1.34, 6.2, 0.01)
  box(g, 0.09, 0.026, 2.26, m.brass, 3.16, 0.74, 6.2, 0.005)
  const wbTex = strategyBoardTexture('whiteboard')
  m.tex.push(wbTex)
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(2.16, 1.08), new THREE.MeshBasicMaterial({ map: wbTex, toneMapped: false }))
  wb.rotation.y = Math.PI / 2
  wb.position.set(3.152, 1.34, 6.2)
  wb.userData.board = true
  dynG.add(wb)

  // mesa grande de reuniões (nogueira envernizada clearcoat + bases em aço preto + calha em latão)
  const tx = 8.75
  const tz = 4.75
  box(g, 4.7, 0.065, 2.05, m.meetingTop, tx, 0.755, tz, 0.03)
  box(g, 1.6, 0.01, 0.16, m.brass, tx, 0.79, tz, 0.003)
  for (const dx of [-1.45, 1.45]) {
    box(g, 0.12, 0.7, 1.15, m.matteBlack, tx + dx, 0.37, tz)
    box(g, 0.56, 0.03, 1.42, m.matteBlack, tx + dx, 0.015, tz)
  }

  // 6 cadeiras de reunião em torno da mesa (3 a norte viradas para +Z, 3 a sul viradas para -Z)
  for (const side of [-1, 1]) {
    for (const dx of [-1.5, 0, 1.5]) {
      const ch = ergoChair(m, m.cyanAccent)
      ch.position.set(tx + dx, 0, tz + side * 1.38)
      ch.rotation.y = side === -1 ? 0 : Math.PI
      g.add(ch)
    }
  }

  pendantLamp(g, m, tx - 1.15, tz, 2.06)
  pendantLamp(g, m, tx + 1.15, tz, 2.06)
  plant(g, m, 13.3, 1.9, true, false, 31)
  plant(g, m, 13.3, 7.3, true, true, 32)
}

/* ---------------- juntar estáticos por material ---------------- */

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

export function buildTradingWorld() {
  const mats = makeMaterials()
  const statics = new THREE.Group()
  const dynamics = new THREE.Group()
  const screens: Record<TraderId, THREE.MeshStandardMaterial[]> = {
    mauricio: [],
    rafael: [],
    ines: [],
    tomas: [],
  }

  buildFloors(statics, mats)
  buildWalls(statics, dynamics, mats)
  buildMauricioOffice(statics, dynamics, mats, screens.mauricio)
  buildTraderOffice(statics, dynamics, mats, {
    cx: -2.25,
    x0: -5.5,
    x1: 1.0,
    name: 'Rafael',
    role: 'Procura trades NQ',
    accent: '#22d3ee',
    accentMat: mats.cyanAccent,
    mode: 'rafael',
    seed: 13,
    screenBucket: screens.rafael,
  })
  buildTraderOffice(statics, dynamics, mats, {
    cx: 4.25,
    x0: 1.0,
    x1: 7.5,
    name: 'Inês',
    role: 'Risco & Prop Firms',
    accent: '#f472b6',
    accentMat: mats.roseAccent,
    mode: 'ines',
    seed: 29,
    screenBucket: screens.ines,
  })
  buildTraderOffice(statics, dynamics, mats, {
    cx: 10.75,
    x0: 7.5,
    x1: 14.0,
    name: 'Tomás',
    role: 'Backtesting',
    accent: '#a3e635',
    accentMat: mats.limeAccent,
    mode: 'tomas',
    seed: 47,
    screenBucket: screens.tomas,
  })
  buildLoungeRoom(statics, dynamics, mats)
  buildKitchenRoom(statics, dynamics, mats)
  buildMeetingRoom(statics, dynamics, mats)

  const merged = mergeStatic(statics)
  const world = new THREE.Group()
  world.add(merged)
  world.add(dynamics)

  // cadeiras ergonómicas nos 4 gabinetes (alinhadas com os lugares sentados)
  const chairAccents = {
    mauricio: mats.goldAccent,
    rafael: mats.cyanAccent,
    ines: mats.roseAccent,
    tomas: mats.limeAccent,
  }
  for (const id of ['mauricio', 'rafael', 'ines', 'tomas'] as const) {
    const tr = TD_TRADERS[id]
    const ch = ergoChair(mats, chairAccents[id])
    ch.position.set(tr.seat.x, 0, tr.seat.z)
    ch.rotation.y = Math.atan2(tr.face.x - tr.seat.x, tr.face.z - tr.seat.z)
    world.add(ch)
  }

  // elevador 3D ao lado do escritório do Maurício (espelho exato do piso Etsy, descendo ao piso 1)
  const elevator = buildElevator3D({ theme: 'trading', position: [TD_FLOOR.minX + 1.48, 0, 0] })
  elevator.group.scale.set(0.94, 1, 0.8) // dentro da laje, encostado ao escritório do Maurício
  world.add(elevator.group)

  const dispose = () => {
    world.remove(elevator.group)
    elevator.dispose()
    world.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        for (const mm of [o.material].flat()) (mm as THREE.Material).dispose()
      }
    })
    for (const t of mats.tex) t.dispose()
    for (const v of Object.values(mats)) if (v instanceof THREE.Material) v.dispose()
    for (const v of Object.values(mats.floor)) v.dispose()
  }

  return { world, elevator, screens, dispose }
}
