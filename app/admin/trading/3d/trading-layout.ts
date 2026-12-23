import type { HumanoidProfile } from '../../office/3d/humanoid'
import type { Vec } from '../../office/layout-map'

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
export type TraderId = 'mauricio' | 'rafael' | 'ines' | 'tomas'

export const TD_FLOOR = { minX: -14, maxX: 14, minZ: -8, maxZ: 8 }
export const TD_CORRIDOR_Z = 0

export const TD_ROOMS: Record<
  TradingRoomId,
  { label: string; sub: string; x0: number; x1: number; z0: number; z1: number; door: Vec; accent: string }
> = {
  mauricio: { label: 'Maurício', sub: 'Coordenador', x0: -14, x1: -5.5, z0: -8, z1: -1, door: { x: -9.5, z: -1 }, accent: '#fbbf24' },
  rafael: { label: 'Rafael', sub: 'NQ / ES', x0: -5.5, x1: 1.0, z0: -8, z1: -1, door: { x: -2.25, z: -1 }, accent: '#22d3ee' },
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
    role: 'Coordenador',
    status: 'A coordenar testes & prop firms',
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
    role: 'NQ / ES',
    status: 'A acompanhar NQ · ES',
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
 * Percurso realista do Tomás entre o seu gabinete, a cozinha (café) e a sala de reuniões pós-teste (ecrã de resultados).
 * Cada paragem tem pontos de passagem livres pelo corredor, orientação final e tempo de pausa.
 */
export type PatrolStop = {
  label: string
  way: Vec[]
  face: Vec
  pauseS: number
  seatAtDesk?: boolean
}

export const TOMAS_PATROL: readonly PatrolStop[] = [
  {
    label: 'A ver resultados pós-teste',
    way: [
      { x: 10.75, z: -3.2 },
      { x: 10.75, z: 0 },
      { x: 8.5, z: 0 },
      { x: 8.5, z: 2.1 },
      { x: 5.5, z: 3.1 },
    ],
    face: { x: 3.1, z: 3.3 },
    pauseS: 6.5,
  },
  {
    label: 'A tirar café na cozinha',
    way: [
      { x: 8.5, z: 2.1 },
      { x: 8.5, z: 0 },
      { x: -0.5, z: 0 },
      { x: -0.5, z: 2.6 },
      { x: -2.2, z: 4.5 },
    ],
    face: { x: -3.55, z: 4.5 },
    pauseS: 5.5,
  },
  {
    label: 'A validar backtests',
    way: [
      { x: -0.5, z: 2.6 },
      { x: -0.5, z: 0 },
      { x: 10.75, z: 0 },
      { x: 10.75, z: -3.2 },
      { x: 10.75, z: -4.72 },
    ],
    face: { x: 10.75, z: -6.6 },
    pauseS: 10,
    seatAtDesk: true,
  },
]
