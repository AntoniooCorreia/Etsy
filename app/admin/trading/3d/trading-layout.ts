import type { HumanoidProfile } from '../../office/3d/humanoid'
import type { Vec } from '../../office/layout-map'
import type { TraderId, TraderLocation } from '@/lib/trading-activity-shared'

/**
 * Planta arquitetónica do Piso 2 — Trading Floor (AntonioLabHQ), à mesma escala e rigor do Office Etsy.
 *
 *   z=-8 ┌──────────────┬───────────┬───────────┬───────────┐
 *        │   MAURÍCIO   │  RAFAEL   │   INÊS    │   TOMÁS   │  gabinetes dark trader
 *   z=-1 ├───door───────┴──door─────┴──door─────┴──door─────┤
 *   [EL] │                  CORREDOR DARK                   │  elevador 3D ao lado do Maurício (x=-14, z=0)
 *   z= 1 ├───door──────────────┬──door──────┬──door─────────┤
 *        │  DESCANSO & JOGOS   │  COZINHA   │   REUNIÕES    │  jogos / café / revisão pós-teste
 *   z= 8 └─────────────────────┴────────────┴───────────────┘
 *       x=-14                 -4            3               14
 */

export type TradingRoomId = 'mauricio' | 'rafael' | 'ines' | 'tomas' | 'descanso' | 'cozinha' | 'reunioes'
export type { TraderId, TraderLocation }

export const TD_FLOOR = { minX: -14, maxX: 14, minZ: -8, maxZ: 8 }
export const TD_CORRIDOR_Z = 0

export const TD_ROOMS: Record<
  TradingRoomId,
  { label: string; sub: string; x0: number; x1: number; z0: number; z1: number; door: Vec; accent: string }
> = {
  mauricio: { label: 'Maurício', sub: 'Aprova · Vê todos', x0: -14, x1: -5.5, z0: -8, z1: -1, door: { x: -9.5, z: -1 }, accent: '#fbbf24' },
  rafael: { label: 'Rafael', sub: 'Procura trades NQ', x0: -5.5, x1: 1.0, z0: -8, z1: -1, door: { x: -2.25, z: -1 }, accent: '#22d3ee' },
  ines: { label: 'Inês', sub: 'Risco & Prop Firms', x0: 1.0, x1: 7.5, z0: -8, z1: -1, door: { x: 4.25, z: -1 }, accent: '#f472b6' },
  tomas: { label: 'Tomás', sub: 'Backtesting', x0: 7.5, x1: 14.0, z0: -8, z1: -1, door: { x: 10.75, z: -1 }, accent: '#a3e635' },
  descanso: { label: 'Descanso', sub: 'Jogos & Lounge', x0: -14, x1: -4, z0: 1, z1: 8, door: { x: -9.0, z: 1 }, accent: '#38bdf8' },
  cozinha: { label: 'Cozinha', sub: 'Café & Bancada', x0: -4, x1: 3, z0: 1, z1: 8, door: { x: -0.5, z: 1 }, accent: '#f59e0b' },
  reunioes: { label: 'Reuniões pós-teste', sub: 'Análise & Estratégia', x0: 3, x1: 14, z0: 1, z1: 8, door: { x: 8.5, z: 1 }, accent: '#67e8f9' },
}

export type TraderSpec = {
  id: TraderId
  name: string
  role: string
  status: string
  accent: string
  seat: Vec
  face: Vec
  stand: Vec
  profile: HumanoidProfile
}

export const TD_TRADERS: Record<TraderId, TraderSpec> = {
  mauricio: {
    id: 'mauricio',
    name: 'Maurício',
    role: 'Aprova · Vê todos',
    status: 'A supervisionar equipa e aprovações',
    accent: '#fbbf24',
    seat: { x: -8.2, z: -5.42 },
    face: { x: -8.2, z: -6.8 },
    stand: { x: -8.2, z: -4.95 },
    profile: {
      skin: '#dfa985',
      top: '#18243b',
      topRough: 0.72,
      accent: '#d9a441',
      trousers: '#1d2330',
      shoe: '#1a1512',
      sole: '#2c2520',
      hair: '#2a2b32',
      hairStyle: 'short',
      beard: true,
      collar: 'blazer',
      accessory: 'watch',
    },
  },
  rafael: {
    id: 'rafael',
    name: 'Rafael',
    role: 'Procura trades NQ',
    status: 'A procurar setups NQ / US100',
    accent: '#22d3ee',
    seat: { x: -2.25, z: -5.22 },
    face: { x: -2.25, z: -6.6 },
    stand: { x: -2.25, z: -4.72 },
    profile: {
      skin: '#d59c76',
      top: '#152e3a',
      topRough: 0.78,
      accent: '#22d3ee',
      trousers: '#1b2435',
      shoe: '#d4dee8',
      sole: '#8ca0b5',
      hair: '#1a181c',
      hairStyle: 'short',
      collar: 'zip',
      accessory: 'headset',
    },
  },
  ines: {
    id: 'ines',
    name: 'Inês',
    role: 'Risco & Prop Firms',
    status: 'A validar risco & drawdown',
    accent: '#f472b6',
    seat: { x: 4.25, z: -5.22 },
    face: { x: 4.25, z: -6.6 },
    stand: { x: 4.25, z: -4.72 },
    profile: {
      skin: '#ecc0a0',
      top: '#592341',
      topRough: 0.82,
      accent: '#f472b6',
      trousers: '#222630',
      shoe: '#1e191d',
      sole: '#332c32',
      hair: '#3b2319',
      hairStyle: 'long',
      collar: 'cardigan',
      accessory: 'glasses',
    },
  },
  tomas: {
    id: 'tomas',
    name: 'Tomás',
    role: 'Backtesting',
    status: 'A validar backtests',
    accent: '#a3e635',
    seat: { x: 10.75, z: -5.22 },
    face: { x: 10.75, z: -6.6 },
    stand: { x: 10.75, z: -4.72 },
    profile: {
      skin: '#e8be9c',
      top: '#1f3324',
      topRough: 0.84,
      accent: '#a3e635',
      trousers: '#1e252e',
      shoe: '#93a0ae',
      sole: '#d6dde4',
      hair: '#4d3524',
      hairStyle: 'full',
      collar: 'hoodie',
      accessory: 'headphones_neck',
    },
  },
}

export const TD_TRADER_IDS: readonly TraderId[] = ['mauricio', 'rafael', 'ines', 'tomas']

/**
 * Lugares reais de destino na planta 3D do piso Trading, para os 4 avatares se moverem
 * conforme a atividade automática (gabinete, sala de reuniões pós-teste, cozinha ou lounge).
 */
export type TradingPlace = {
  key: string
  room: TradingRoomId
  seat: Vec
  stand: Vec
  face: Vec
  via: Vec[]
  hipY: number
  kind: 'desk' | 'meeting' | 'sofa' | 'standing'
}

const MEETING_SPOTS: Record<TraderId, { seat: Vec; stand: Vec; face: Vec; via: Vec[] }> = {
  mauricio: { seat: { x: 7.25, z: 3.37 }, stand: { x: 7.25, z: 2.75 }, face: { x: 7.25, z: 4.75 }, via: [{ x: 8.5, z: 2.2 }, { x: 7.25, z: 2.4 }] },
  rafael: { seat: { x: 8.75, z: 3.37 }, stand: { x: 8.75, z: 2.75 }, face: { x: 8.75, z: 4.75 }, via: [{ x: 8.5, z: 2.2 }] },
  ines: { seat: { x: 10.25, z: 3.37 }, stand: { x: 10.25, z: 2.75 }, face: { x: 10.25, z: 4.75 }, via: [{ x: 8.5, z: 2.2 }, { x: 10.25, z: 2.4 }] },
  tomas: { seat: { x: 8.75, z: 6.13 }, stand: { x: 8.75, z: 6.75 }, face: { x: 8.75, z: 4.75 }, via: [{ x: 8.5, z: 2.2 }, { x: 5.5, z: 2.6 }, { x: 5.5, z: 6.75 }] },
}

const KITCHEN_SPOTS: Record<TraderId, { pos: Vec; face: Vec }> = {
  mauricio: { pos: { x: -2.1, z: 3.85 }, face: { x: -3.55, z: 3.85 } },
  rafael: { pos: { x: -2.1, z: 5.05 }, face: { x: -3.55, z: 5.05 } },
  ines: { pos: { x: -2.2, z: 4.45 }, face: { x: -3.55, z: 4.45 } },
  tomas: { pos: { x: -1.5, z: 3.35 }, face: { x: 0.45, z: 5.15 } },
}

const LOUNGE_SPOTS: Record<TraderId, { seat: Vec; stand: Vec; face: Vec; kind: 'sofa' | 'standing'; via: Vec[] }> = {
  mauricio: { seat: { x: -10.35, z: 4.15 }, stand: { x: -11.0, z: 4.15 }, face: { x: -13.75, z: 5.1 }, kind: 'sofa', via: [{ x: -9.0, z: 2.4 }, { x: -11.0, z: 3.0 }] },
  rafael: { seat: { x: -10.35, z: 5.1 }, stand: { x: -11.0, z: 5.1 }, face: { x: -13.75, z: 5.1 }, kind: 'sofa', via: [{ x: -9.0, z: 2.4 }, { x: -11.0, z: 3.4 }] },
  ines: { seat: { x: -10.35, z: 6.05 }, stand: { x: -11.0, z: 6.05 }, face: { x: -13.75, z: 5.1 }, kind: 'sofa', via: [{ x: -9.0, z: 2.4 }, { x: -11.0, z: 3.6 }] },
  tomas: { seat: { x: -6.3, z: 3.05 }, stand: { x: -6.3, z: 3.05 }, face: { x: -6.3, z: 4.9 }, kind: 'standing', via: [{ x: -9.0, z: 2.4 }, { x: -6.3, z: 2.4 }] },
}

export function tradingPlaceFor(id: TraderId, location: TraderLocation): TradingPlace {
  if (location === 'reunioes') {
    const s = MEETING_SPOTS[id]
    return { key: `meet-${id}`, room: 'reunioes', seat: s.seat, stand: s.stand, face: s.face, via: s.via, hipY: 0.55, kind: 'meeting' }
  }
  if (location === 'cozinha') {
    const s = KITCHEN_SPOTS[id]
    return { key: `kit-${id}`, room: 'cozinha', seat: s.pos, stand: s.pos, face: s.face, via: [{ x: -0.5, z: 2.4 }], hipY: 0.55, kind: 'standing' }
  }
  if (location === 'descanso') {
    const s = LOUNGE_SPOTS[id]
    return { key: `lng-${id}`, room: 'descanso', seat: s.seat, stand: s.stand, face: s.face, via: s.via, hipY: s.kind === 'sofa' ? 0.5 : 0.55, kind: s.kind }
  }
  const tr = TD_TRADERS[id]
  const doorX = TD_ROOMS[id].door.x
  return {
    key: `desk-${id}`,
    room: id,
    seat: tr.seat,
    stand: tr.stand,
    face: tr.face,
    via: [{ x: doorX, z: -2.4 }, { x: tr.stand.x, z: -3.2 }],
    hipY: 0.55,
    kind: 'desk',
  }
}

/** Caminho livre pelo corredor central (z=0) e portas das salas, sem atravessar paredes nem secretárias. */
export function tradingRouteBetween(fromPos: Vec, from: TradingPlace | null, to: TradingPlace): Vec[] {
  const pts: Vec[] = [fromPos]
  if (from && from.room === to.room) {
    pts.push(to.stand)
  } else {
    if (from) {
      pts.push(...[...from.via].reverse())
      const fd = TD_ROOMS[from.room].door
      pts.push(fd, { x: fd.x, z: TD_CORRIDOR_Z })
    } else {
      pts.push({ x: fromPos.x, z: TD_CORRIDOR_Z })
    }
    const td = TD_ROOMS[to.room].door
    pts.push({ x: td.x, z: TD_CORRIDOR_Z }, td, ...to.via, to.stand)
  }
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.05)
}
