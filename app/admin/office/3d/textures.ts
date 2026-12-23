import * as THREE from 'three'

/**
 * Texturas do Office feitas no browser (canvas), sem descarregar imagens:
 * soalho de madeira, alcatifa, ladrilho, gesso, tecido e madeira de móveis.
 * Cada textura tem cor (map) e relevo (normalMap) calculado a partir de um mapa de alturas.
 * Determinísticas (semente fixa), para a cena ser sempre igual.
 */

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Painter = (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, n: number, r: () => number) => void

/** Normal map a partir de um mapa de alturas em tons de cinzento. */
function normalFromHeight(h: CanvasRenderingContext2D, n: number, strength: number) {
  const src = h.getImageData(0, 0, n, n).data
  const out = document.createElement('canvas')
  out.width = out.height = n
  const o = out.getContext('2d')!
  const img = o.createImageData(n, n)
  const at = (x: number, y: number) => src[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength
      const len = Math.hypot(dx, dy, 1)
      const i = (y * n + x) * 4
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  o.putImageData(img, 0, 0)
  return out
}

function make(n: number, seed: number, strength: number, paint: Painter) {
  const cc = document.createElement('canvas')
  const hc = document.createElement('canvas')
  cc.width = cc.height = hc.width = hc.height = n
  const c = cc.getContext('2d')!
  const h = hc.getContext('2d')!
  h.fillStyle = '#808080'
  h.fillRect(0, 0, n, n)
  paint(c, h, n, rng(seed))
  const map = new THREE.CanvasTexture(cc)
  map.colorSpace = THREE.SRGBColorSpace
  const normal = new THREE.CanvasTexture(normalFromHeight(h, n, strength))
  for (const t of [map, normal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 4
  }
  return { map, normal }
}

function noise(c: CanvasRenderingContext2D, n: number, r: () => number, count: number, size: number, alpha: number, dark: string, light: string) {
  for (let i = 0; i < count; i++) {
    c.globalAlpha = alpha * r()
    c.fillStyle = r() < 0.5 ? dark : light
    const s = size * (0.4 + r())
    c.fillRect(r() * n, r() * n, s, s)
  }
  c.globalAlpha = 1
}

/** Soalho de carvalho: tábuas desencontradas, veio e juntas em relevo. */
export function woodFloor(base = '#c9a57c', n = 512) {
  return make(n, 7, 6, (c, h, n, r) => {
    const rows = 8
    const ph = n / rows
    for (let row = 0; row < rows; row++) {
      let x = -r() * n * 0.5
      while (x < n) {
        const len = n * (0.35 + r() * 0.45)
        const tone = 0.86 + r() * 0.22
        const col = new THREE.Color(base).multiplyScalar(tone)
        c.fillStyle = `#${col.getHexString()}`
        c.fillRect(x, row * ph, len, ph)
        // veio
        for (let g = 0; g < 26; g++) {
          c.strokeStyle = `rgba(70,45,25,${0.05 + r() * 0.08})`
          c.lineWidth = 0.6 + r() * 1.4
          const y = row * ph + r() * ph
          c.beginPath()
          c.moveTo(x, y)
          for (let s = 0; s <= 8; s++) c.lineTo(x + (len * s) / 8, y + Math.sin(s * 0.9 + r() * 2) * ph * 0.06)
          c.stroke()
        }
        // juntas
        c.fillStyle = 'rgba(40,25,15,0.55)'
        c.fillRect(x, row * ph, 1.5, ph)
        h.fillStyle = '#303030'
        h.fillRect(x, row * ph, 2, ph)
        x += len
      }
      c.fillStyle = 'rgba(40,25,15,0.5)'
      c.fillRect(0, row * ph, n, 1.5)
      h.fillStyle = '#303030'
      h.fillRect(0, row * ph, n, 2)
    }
    noise(h, n, r, 2500, 2, 0.25, '#707070', '#909090')
  })
}

/** Alcatifa da sala de reuniões: fibras finas. */
export function carpet(base = '#5d6b70', n = 256) {
  return make(n, 11, 2.5, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    noise(c, n, r, 9000, 1.6, 0.35, '#2e3a3e', '#8d9aa0')
    noise(h, n, r, 9000, 1.6, 0.8, '#5a5a5a', '#a8a8a8')
  })
}

/** Ladrilho claro do lounge (terrazzo), com juntas. */
export function tiles(base = '#e8e1d5', n = 512) {
  return make(n, 23, 5, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = ['#b9ad9b', '#d6cbb9', '#9c9488', '#f4efe6', '#c7a98a'][Math.floor(r() * 5)]
      c.globalAlpha = 0.5 + r() * 0.5
      c.beginPath()
      c.ellipse(r() * n, r() * n, 1 + r() * 4, 1 + r() * 3, r() * 3, 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
    const k = 4
    for (let i = 0; i <= k; i++) {
      const p = (i * n) / k
      c.fillStyle = 'rgba(120,110,95,0.7)'
      c.fillRect(p - 1, 0, 2, n)
      c.fillRect(0, p - 1, n, 2)
      h.fillStyle = '#404040'
      h.fillRect(p - 1.5, 0, 3, n)
      h.fillRect(0, p - 1.5, n, 3)
    }
  })
}

/** Betão polido do corredor e do átrio. */
export function concrete(base = '#c9c5bd', n = 256) {
  return make(n, 31, 1.5, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let i = 0; i < 60; i++) {
      const g = c.createRadialGradient(r() * n, r() * n, 0, r() * n, r() * n, 20 + r() * 60)
      g.addColorStop(0, `rgba(${r() < 0.5 ? '90,88,84' : '235,232,226'},0.08)`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.fillRect(0, 0, n, n)
    }
    noise(c, n, r, 3000, 1.2, 0.2, '#8a8780', '#e2ded6')
    noise(h, n, r, 3000, 1.2, 0.4, '#707070', '#909090')
  })
}

/** Gesso das paredes: quase liso, com textura muito leve. */
export function plaster(base = '#f3f0ea', n = 256) {
  return make(n, 41, 1.2, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    noise(c, n, r, 2500, 3, 0.06, '#c9c3b8', '#ffffff')
    noise(h, n, r, 4000, 3, 0.5, '#6f6f6f', '#959595')
  })
}

/** Tecido (sofá, cadeiras): trama em relevo. */
export function fabric(base = '#5f7f7a', n = 128) {
  return make(n, 53, 3, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let y = 0; y < n; y += 2) {
      for (let x = 0; x < n; x += 2) {
        const odd = (x + y) % 4 === 0
        c.fillStyle = odd ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'
        c.fillRect(x, y, 2, 2)
        h.fillStyle = odd ? '#a0a0a0' : '#606060'
        h.fillRect(x, y, 2, 2)
      }
    }
    noise(c, n, r, 800, 1, 0.15, '#000000', '#ffffff')
  })
}

/** Madeira de móveis (tampos, mesa de reuniões). */
export function woodPanel(base = '#9a7352', n = 256) {
  return make(n, 67, 2, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let g = 0; g < 90; g++) {
      c.strokeStyle = `rgba(60,35,20,${0.04 + r() * 0.1})`
      c.lineWidth = 0.5 + r() * 2
      const y = r() * n
      c.beginPath()
      c.moveTo(0, y)
      for (let s = 0; s <= 16; s++) c.lineTo((n * s) / 16, y + Math.sin(s * 0.7 + g) * 3 * r())
      c.stroke()
    }
    noise(h, n, r, 1500, 1.5, 0.3, '#707070', '#909090')
  })
}

/** Ecrã com uma interface genérica (linhas de texto, gráfico ou código), sem marcas. */
export function screenUI(kind: 'gestao' | 'producao' | 'lab', w = 256, h = 160) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const c = cv.getContext('2d')!
  const r = rng(kind.length * 17)
  c.fillStyle = kind === 'producao' ? '#1d2126' : kind === 'lab' ? '#101830' : '#f4f2ec'
  c.fillRect(0, 0, w, h)
  c.fillStyle = kind === 'gestao' ? '#1c4650' : '#2b3340'
  c.fillRect(0, 0, w, 14)
  if (kind === 'gestao') {
    // tabela de aprovações + barras
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? '#e8e4da' : '#f9f8f4'
      c.fillRect(10, 22 + i * 15, w * 0.55, 14)
      c.fillStyle = ['#2f8a5b', '#b7791f', '#b2453a'][Math.floor(r() * 3)]
      c.fillRect(14, 26 + i * 15, 6, 6)
      c.fillStyle = '#6c726f'
      c.fillRect(26, 27 + i * 15, 40 + r() * 60, 4)
    }
    for (let i = 0; i < 6; i++) {
      c.fillStyle = '#e3b517'
      const bh = 20 + r() * 80
      c.fillRect(w * 0.62 + i * 14, h - 14 - bh, 10, bh)
    }
  } else if (kind === 'producao') {
    for (let i = 0; i < 12; i++) {
      let x = 10 + (i % 4 === 0 ? 0 : 12)
      for (let k = 0; k < 4; k++) {
        const len = 10 + r() * 40
        c.fillStyle = ['#d19a66', '#98c379', '#61afef', '#c678dd', '#abb2bf'][Math.floor(r() * 5)]
        c.fillRect(x, 22 + i * 11, len, 5)
        x += len + 6
      }
    }
  } else {
    c.strokeStyle = '#7fd1c7'
    c.lineWidth = 2
    c.beginPath()
    for (let x = 0; x <= w; x += 4) c.lineTo(x, h * 0.55 + Math.sin(x / 18) * 22 + Math.sin(x / 7) * 6)
    c.stroke()
    c.strokeStyle = '#8fa3ff'
    c.beginPath()
    for (let x = 0; x <= w; x += 4) c.lineTo(x, h * 0.7 + Math.cos(x / 25) * 14)
    c.stroke()
    for (let i = 0; i < 5; i++) {
      c.fillStyle = '#f2c14e'
      c.fillRect(10 + i * 48, 22, 36, 6)
    }
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Metal escovado (portas de elevador, frigorífico, detalhes arquitetónicos): risco fino direcional + relevo. */
export function brushedMetal(base = '#7c766b', n = 256) {
  return make(n, 89, 2.2, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let y = 0; y < n; y++) {
      const v = (r() - 0.5) * 26
      c.fillStyle = v > 0 ? `rgba(255,255,255,${(v / 255).toFixed(3)})` : `rgba(0,0,0,${(-v / 255).toFixed(3)})`
      c.fillRect(0, y, n, 1)
      const hv = Math.round(128 + v * 1.4)
      h.fillStyle = `rgb(${hv},${hv},${hv})`
      h.fillRect(0, y, n, 1)
    }
    // micro-estrias horizontais mais finas
    for (let i = 0; i < 600; i++) {
      const y = r() * n
      const x = r() * n
      const w = 18 + r() * 70
      c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)'
      c.fillRect(x, y, w, 1)
    }
  })
}

/** Pedra escura amaciada (ardósia / basalto para o portal do elevador e piso trading). */
export function darkStone(base = '#262930', n = 256) {
  return make(n, 103, 2.0, (c, h, n, r) => {
    c.fillStyle = base
    c.fillRect(0, 0, n, n)
    for (let i = 0; i < 45; i++) {
      const g = c.createRadialGradient(r() * n, r() * n, 0, r() * n, r() * n, 24 + r() * 58)
      g.addColorStop(0, r() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.12)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.fillRect(0, 0, n, n)
    }
    // veios minerais subtis
    for (let i = 0; i < 14; i++) {
      c.strokeStyle = `rgba(200,195,185,${0.03 + r() * 0.04})`
      c.lineWidth = 0.7 + r() * 1.2
      c.beginPath()
      let x = r() * n
      let y = r() * n
      c.moveTo(x, y)
      for (let s = 0; s < 6; s++) {
        x += (r() - 0.35) * 44
        y += (r() - 0.5) * 28
        c.lineTo(x, y)
      }
      c.stroke()
    }
    noise(c, n, r, 2400, 1.4, 0.14, '#101216', '#565c68')
    noise(h, n, r, 2400, 1.4, 0.45, '#686868', '#989898')
  })
}
