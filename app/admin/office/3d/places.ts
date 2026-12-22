import type { Agent, State } from '@/lib/team-shared'
import { DESKS, LOUNGE_SPOTS, MEETING_SEATS, pathBetween, type Vec } from '../layout-map'

/**
 * Lugares onde um avatar se senta, com tudo o que a animação precisa:
 *  - seat: onde ficam as ancas quando está sentado (centro do assento);
 *  - stand: onde está de pé antes de se sentar (entre a cadeira e a mesa), virado para "face";
 *  - via: pontos de passagem dentro da sala, para não atravessar mesas nem cadeiras;
 *  - hipY: altura das ancas sentado (cadeira 0,55; sofá 0,50).
 * O lugar de cada agente sai SÓ do estado real comunicado pela API (targetFor), nunca do relógio.
 */
export type Place = { key: string; room: string; seat: Vec; stand: Vec; face: Vec; via: Vec[]; hipY: number; kind: 'desk' | 'meeting' | 'sofa'; scoot?: Vec }

export const toward = (a: Vec, b: Vec, d: number): Vec => {
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
  return { x: a.x + ((b.x - a.x) / l) * d, z: a.z + ((b.z - a.z) / l) * d }
}

export function placeFor(agent: Agent, state: State): Place {
  if (state === 'em_reuniao') {
    const s = MEETING_SEATS[agent]
    if (agent === 'muse') {
      return { key: `m-${agent}`, room: 'reunioes', seat: s.seat, stand: { x: 0, z: 3.0 }, face: s.face, via: [{ x: 0.8, z: 2.0 }, { x: 0.8, z: 3.0 }], hipY: 0.55, kind: 'meeting' }
    }
    const side = agent === 'claude' ? -1 : 1
    return {
      key: `m-${agent}`, room: 'reunioes', seat: s.seat, stand: { x: side * 2.12, z: 4.5 }, face: s.face,
      via: [{ x: side * 1.2, z: 2.0 }, { x: side * 2.12, z: 2.6 }], hipY: 0.55, kind: 'meeting',
    }
  }
  if (state === 'parado') {
    const s = LOUNGE_SPOTS[agent]
    const via = agent === 'muse' ? [{ x: 6.0, z: 4.6 }] : agent === 'claude' ? [{ x: 6.7, z: 4.6 }] : [{ x: 10.0, z: 4.6 }]
    return { key: `l-${agent}`, room: 'lounge', seat: { x: s.seat.x, z: 6.78 }, stand: { x: s.seat.x, z: 6.22 }, face: s.face, via, hipY: 0.5, kind: 'sofa' }
  }
  // a_trabalhar e a_rever: no próprio gabinete, à secretária
  // As distâncias contam-se a partir do ecrã: cadeira vazia recuada a 1,7; senta-se nela e depois rola até 1,35,
  // para as mãos chegarem ao teclado. Ao levantar-se faz o contrário.
  const d = DESKS[agent]
  const stand = { x: d.seat.x, z: d.screen.z + 1.22 }
  return {
    key: `d-${agent}`, room: agent, seat: { x: d.seat.x, z: d.screen.z + 1.7 }, scoot: { x: d.seat.x, z: d.screen.z + 1.35 }, stand, face: d.screen,
    via: [{ x: d.seat.x + 0.85, z: -2.2 }, { x: d.seat.x + 0.85, z: stand.z }], hipY: 0.55, kind: 'desk',
  }
}

/** Caminho pelo corredor e portas (layout-map), com os pontos de passagem de saída e de chegada. */
export function routeBetween(fromPos: Vec, from: Place | null, to: Place): Vec[] {
  const exit = from ? [...from.via].reverse() : []
  const start = exit.length ? exit[exit.length - 1] : fromPos
  const middle = pathBetween(start, to.via[0] ?? to.stand)
  const pts = [fromPos, ...exit, ...middle.slice(1), ...to.via.slice(1), to.stand]
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.05)
}

/**
 * Suaviza um caminho de segmentos retos: cada esquina vira uma curva (Bézier quadrática)
 * com raio até 0,55 m, e devolve pontos densos (≈ 5 cm) com a distância acumulada.
 */
export function smoothPath(pts: Vec[], radius = 0.55): { p: Vec[]; s: number[]; length: number } {
  const out: Vec[] = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const la = Math.hypot(b.x - a.x, b.z - a.z)
    const lc = Math.hypot(c.x - b.x, c.z - b.z)
    const r = Math.min(radius, la / 2, lc / 2)
    const p0 = toward(b, a, r)
    const p2 = toward(b, c, r)
    out.push(p0)
    for (let k = 1; k < 8; k++) {
      const t = k / 8
      const u = 1 - t
      out.push({ x: u * u * p0.x + 2 * u * t * b.x + t * t * p2.x, z: u * u * p0.z + 2 * u * t * b.z + t * t * p2.z })
    }
    out.push(p2)
  }
  out.push(pts[pts.length - 1])
  // reamostrar
  const dense: Vec[] = [out[0]]
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1]
    const b = out[i]
    const l = Math.hypot(b.x - a.x, b.z - a.z)
    const k = Math.max(1, Math.ceil(l / 0.05))
    for (let j = 1; j <= k; j++) dense.push({ x: a.x + ((b.x - a.x) * j) / k, z: a.z + ((b.z - a.z) * j) / k })
  }
  const s = [0]
  for (let i = 1; i < dense.length; i++) s.push(s[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z))
  return { p: dense, s, length: s[s.length - 1] }
}

/** Ponto e direção a uma distância d do início do caminho. */
export function sampleAt(path: { p: Vec[]; s: number[] }, d: number): { pos: Vec; dir: Vec } {
  const { p, s } = path
  let lo = 0
  let hi = s.length - 1
  if (d >= s[hi]) {
    const a = p[Math.max(0, hi - 1)]
    const b = p[hi]
    return { pos: b, dir: { x: b.x - a.x, z: b.z - a.z } }
  }
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (s[m] <= d) lo = m
    else hi = m
  }
  const t = (d - s[lo]) / (s[hi] - s[lo] || 1)
  const a = p[lo]
  const b = p[hi]
  return { pos: { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, dir: { x: b.x - a.x, z: b.z - a.z } }
}
