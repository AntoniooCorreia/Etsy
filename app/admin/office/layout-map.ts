import type { Agent, State } from '@/lib/team-shared'
import type { Rest } from './rest'

/**
 * Planta do Office (AntonioLabHQ), em unidades do mundo: x da esquerda para a direita, z de trás para a frente.
 * A mesma planta serve a vista 2D (vista de cima) e a cena 3D, para ficarem iguais.
 *
 *   z=-8 ┌──────────┬──────────┬──────────┬───────┐
 *        │  Muse    │  Claude  │  Gemini  │       │   gabinetes (gestão / estúdio de produção / ateliê de pesquisa)
 *   z=-1 ├──door────┴──door────┴──door────┤       │
 *        │            corredor          door Usage │   quadro de uso (semana, dia, 5 horas)
 *   z= 1 ├──door────┬──door────┬──door────┤       │
 *        │  Átrio   │ Reuniões │ Lounge   │       │   parede de KPIs da loja / mesa grande / café
 *   z= 8 └──────────┴──────────┴──────────┴───────┘
 *       x=-12      -4          4          12      17
 */

export type Vec = { x: number; z: number }
export type RoomId = 'muse' | 'claude' | 'gemini' | 'atrio' | 'reunioes' | 'lounge' | 'usage'

export const FLOOR = { minX: -12, maxX: 17, minZ: -8, maxZ: 8 }
export const CORRIDOR_Z = 0
/** O corredor acaba na porta da sala Usage. */
export const CORRIDOR_END = 12

export const ROOMS: Record<RoomId, { label: string; sub: string; x0: number; x1: number; z0: number; z1: number; door: Vec; floor: string }> = {
  muse: { label: 'Muse', sub: 'Gestão', x0: -12, x1: -4, z0: -8, z1: -1, door: { x: -8, z: -1 }, floor: '#e2d7c8' },
  claude: { label: 'Claude', sub: 'Estúdio de produção', x0: -4, x1: 4, z0: -8, z1: -1, door: { x: 0, z: -1 }, floor: '#efe7dc' },
  gemini: { label: 'Gemini', sub: 'Ateliê de pesquisa', x0: 4, x1: 12, z0: -8, z1: -1, door: { x: 8, z: -1 }, floor: '#ece0cd' },
  atrio: { label: 'Átrio', sub: 'KPIs da loja', x0: -12, x1: -4, z0: 1, z1: 8, door: { x: -8, z: 1 }, floor: '#e6ebe8' },
  reunioes: { label: 'Sala de reuniões', sub: 'Mesa grande', x0: -4, x1: 4, z0: 1, z1: 8, door: { x: 0, z: 1 }, floor: '#ece7dd' },
  lounge: { label: 'Lounge', sub: 'Café', x0: 4, x1: 12, z0: 1, z1: 8, door: { x: 8, z: 1 }, floor: '#efe5d6' },
  // ninguém trabalha aqui: a sala é do quadro; entra-se pelo fundo do corredor
  usage: { label: 'Usage', sub: 'Uso e limites', x0: 12, x1: 17, z0: -8, z1: 8, door: { x: CORRIDOR_END, z: CORRIDOR_Z }, floor: '#e2e3ee' },
}

/** Secretária de cada um: onde fica sentado (seat) e para onde olha (o ecrã). */
export const DESKS: Record<Agent, { seat: Vec; screen: Vec }> = {
  muse: { seat: { x: -6.3, z: -5.25 }, screen: { x: -6.3, z: -7.05 } },
  claude: { seat: { x: 0, z: -5.0 }, screen: { x: 0, z: -6.8 } },
  gemini: { seat: { x: 6.25, z: -4.95 }, screen: { x: 6.25, z: -6.75 } },
}

export type BoxZone = { x: number; z: number; w: number; d: number }
export type MonitorSpec = { id: string; x: number; z: number; w: number; h: number; rotY: number }

/**
 * Planta de precisão ao centímetro do escritório de sonho do Muse ("Gestão"):
 * - Zona 1 (Nordeste): secretária em L de nogueira escura fumada, 2 ultrawides 21:9 em braço duplo, MacBook Pro na asa direita, cadeira preta ergonómica e painel ripado com luz quente 2700K
 * - Zona 2 (Noroeste): quadro de giz de KPIs ao vivo em moldura de nogueira escura com luz de galeria quente, 100% desimpedido
 * - Zona 3 (Oeste / Sudoeste): janela panorâmica de Lisboa (5,20 m, caixilho preto fino, peitoril em pedra lioz, vista Tejo / Ponte 25 de Abril), sofá em lã antracite, mesa de apoio e candeeiro de pé quente
 * - Zona 4 (Sudeste): estação de café de especialidade (máquina espresso preta, moinho, chávenas) e apontamentos botânicos sem lixo visual
 * Partilhada entre 3D, 2D e testes para garantir zero colisões e eixo de circulação livre desde a porta (-8, -1).
 */
export const MUSE_STUDIO = {
  wallH: 2.25,
  palette: {
    floor: '#5d4230',
    walnutDark: '#4a3222',
    walnutDeep: '#2b1d14',
    matteBlack: '#18191c',
    charcoal: '#2a2c30',
    graphite: '#3a3d42',
    plasterWarm: '#ece6dc',
    lioz: '#e8dfd1',
    brassWarm: '#c89b54',
    amberLight: '#ffd296',
    slate: '#182422',
    cognac: '#9e623c',
    linen: '#ddd4c6',
    silver: '#c9ccd1',
  },
  lisbonWindow: { x: -11.93, z: -4.4, w: 0.14, d: 5.2, sillY: 0.86, topY: 2.08 } as BoxZone & { sillY: number; topY: number },
  chalkboard: { x: -9.75, z: -7.89, w: 2.44, d: 0.1, bottomY: 0.88, topY: 2.12 } as BoxZone & { bottomY: number; topY: number },
  acousticWall: { x: -6.1, z: -7.9, w: 3.6, d: 0.08 } as BoxZone,
  deskMain: { x: -6.3, z: -6.55, w: 2.6, d: 0.9 } as BoxZone,
  deskWing: { x: -4.59, z: -5.9, w: 0.82, d: 2.2 } as BoxZone,
  sofa: { x: -11.18, z: -3.45, w: 0.96, d: 2.3 } as BoxZone,
  coffeeTable: { x: -9.84, z: -3.45, w: 0.62, d: 1.16 } as BoxZone,
  coffeeBar: { x: -4.55, z: -2.95, w: 0.58, d: 1.8 } as BoxZone,
  monitors: [
    { id: 'muse-uw-left', x: -6.78, z: -6.76, w: 0.94, h: 0.4, rotY: 0.14 },
    { id: 'muse-uw-right', x: -5.82, z: -6.76, w: 0.94, h: 0.4, rotY: -0.14 },
  ] as readonly MonitorSpec[],
  macbook: { x: -4.62, z: -5.48, w: 0.36, d: 0.25, rotY: -0.92 },
  lamps: {
    floor: { x: -11.38, z: -1.68 } as Vec,
    desk: { x: -7.42, z: -6.76 } as Vec,
  },
} as const

export const MUSE_RUGS: readonly RugSpec[] = [
  { id: 'muse-desk', x: -6.1, z: -5.85, w: 3.6, d: 2.8, base: '#d9d0c1', accent: '#4a3222', trim: '#2b2d30', pattern: 'executive' },
  { id: 'muse-lounge', x: -10.48, z: -3.45, w: 2.52, d: 3.0, base: '#e2d9ca', accent: '#9e623c', trim: '#34363a', pattern: 'lisbon-line' },
]

export const MUSE_PLANTS: readonly PlantSpec[] = [
  { id: 'muse-olive', x: -11.4, z: -7.35, kind: 'tall', pot: '#2a2c30' },
  { id: 'muse-monstera', x: -11.34, z: -5.45, kind: 'bush', pot: '#3b3530' },
  { id: 'muse-ficus', x: -4.6, z: -1.52, kind: 'bush', pot: '#2a2c30' },
]

/**
 * Planta de precisão do estúdio de produção do Claude ("Estúdio de produção"):
 * Identidade Nórdico-Editorial artesanal: carvalho mel, verde pinho profundo, pedra calcária, argila terracota e bronze escovado.
 * - Zona 1 (Centro-Norte): secretária de produção em carvalho mel, ecrã principal 27" + monitor vertical de código/provas em braço duplo de bronze, monitores de estúdio, mesa digitalizadora, cadeira em pinho/carvalho e painel acústico ripado com provas emolduradas
 * - Zona 2 (Oeste): estante de arquivo/amostras de produção + bancada de provas e revisão editorial em pedra calcária
 * - Zona 3 (Este): recanto criativo com daybed em lã verde-pinho, mesa lateral canelada em pedra calcária e candeeiro de pé em bronze
 * - Zona 4 (Nordeste / Sudoeste): estação de café de filtro / pour-over com prateleiras flutuantes + consola baixa de entrada com cestos tecidos e apontamentos botânicos
 * Partilhada entre 3D, 2D e testes para garantir zero colisões e eixo central livre desde a porta (0, -1).
 */
export const CLAUDE_STUDIO = {
  wallH: 2.08,
  palette: {
    floor: '#efe7dc',
    oak: '#cfa678',
    oakDark: '#8c6745',
    pine: '#25433a',
    pineLight: '#3d6357',
    limestone: '#f3eee5',
    clay: '#c46d4e',
    bronze: '#b58958',
    slate: '#22272a',
    linen: '#e8dfd0',
    amberGlow: '#ffd9a0',
  },
  acousticWall: { x: 0.0, z: -7.9, w: 3.2, d: 0.08 } as BoxZone,
  craftShelf: { x: -2.85, z: -7.56, w: 1.85, d: 0.52 } as BoxZone,
  teaBar: { x: 2.8, z: -7.56, w: 1.8, d: 0.54 } as BoxZone,
  shelves: { x: 2.8, z: -7.78, w: 1.45, d: 0.24 } as BoxZone,
  deskMain: { x: 0.0, z: -6.35, w: 2.5, d: 0.9 } as BoxZone,
  proofTable: { x: -3.38, z: -4.25, w: 0.84, d: 2.2 } as BoxZone,
  daybed: { x: 3.3, z: -3.85, w: 0.92, d: 2.2 } as BoxZone,
  sideTable: { x: 2.04, z: -3.85, w: 0.62, d: 0.62 } as BoxZone,
  entryConsole: { x: -2.65, z: -1.56, w: 1.65, d: 0.46 } as BoxZone,
  monitors: [
    { id: 'claude-display-main', x: -0.2, z: -6.58, w: 0.92, h: 0.52, rotY: 0.06 },
    { id: 'claude-display-portrait', x: 0.58, z: -6.54, w: 0.36, h: 0.56, rotY: -0.24 },
  ] as readonly MonitorSpec[],
  lamps: {
    floor: { x: 3.4, z: -2.25 } as Vec,
    desk: { x: -0.96, z: -6.56 } as Vec,
  },
} as const

export const CLAUDE_RUGS: readonly RugSpec[] = [
  { id: 'claude-work', x: 0.0, z: -5.65, w: 3.2, d: 2.7, base: '#ebe3d5', accent: '#25433a', trim: '#8c6745', pattern: 'atelier-grid' },
  { id: 'claude-lounge', x: 2.75, z: -3.85, w: 2.1, d: 2.8, base: '#efe6d8', accent: '#c46d4e', trim: '#3d6357', pattern: 'clay-weave' },
]

export const CLAUDE_PLANTS: readonly PlantSpec[] = [
  { id: 'claude-ficus', x: -3.4, z: -6.45, kind: 'tall', pot: '#c46d4e' },
  { id: 'claude-olive', x: 3.42, z: -6.3, kind: 'tall', pot: '#25433a' },
  { id: 'claude-fern', x: 3.35, z: -1.58, kind: 'bush', pot: '#e8dfd0' },
]

export const CLAUDE_ART: readonly ArtSpec[] = [
  { id: 'claude-proof-1', x: -0.72, z: -7.84, w: 0.96, h: 0.72, motif: 'atelier-arch', frame: '#b58958' },
  { id: 'claude-proof-2', x: 0.72, z: -7.84, w: 0.96, h: 0.72, motif: 'botanical-grid', frame: '#b58958' },
]

/**
 * Planta reestruturada do escritório do Gemini ("Ateliê de pesquisa"):
 * - Zona 1 (Noroeste): secretária em L em nogueira quente + painel acústico ripado + cadeira índigo/nogueira
 * - Zona 2 (Nordeste): aparador biblioteca/chá/vinil + prateleiras flutuantes + árvore oliveira
 * - Zona 3 (Sudeste): recanto de leitura e ideação com poltrona índigo, pufe bouclé, mesa travertino e candeeiro de arco
 * - Zona 4 (Sudoeste): estante baixa de entrada com globo celestial em latão e planta frondosa
 * Partilhada entre 3D, 2D e testes para garantir zero colisões e caminho livre desde a porta (8, -1).
 */
export const GEMINI_STUDIO = {
  palette: {
    floor: '#ece0cd',
    walnut: '#8f6342',
    walnutDark: '#523b2c',
    oak: '#cca072',
    indigo: '#33416e',
    indigoDeep: '#273154',
    sage: '#587462',
    terracotta: '#c96d49',
    cream: '#f2e9db',
    travertine: '#efe6d8',
    brass: '#cfa255',
    felt: '#41352d',
  },
  acousticWall: { x: 6.25, z: -7.9, w: 3.8, d: 0.08 } as BoxZone,
  deskMain: { x: 6.25, z: -6.31, w: 2.95, d: 1.0 } as BoxZone,
  deskWing: { x: 4.8, z: -5.53, w: 0.84, d: 2.56 } as BoxZone,
  credenza: { x: 9.65, z: -7.35, w: 2.2, d: 0.56 } as BoxZone,
  shelves: { x: 10.45, z: -7.75, w: 0.88, d: 0.24 } as BoxZone,
  loungeChair: { x: 10.65, z: -4.15, w: 0.96, d: 0.9 } as BoxZone,
  ottoman: { x: 9.72, z: -3.55, w: 0.68, d: 0.68 } as BoxZone,
  sideTable: { x: 10.75, z: -2.65, w: 0.72, d: 0.72 } as BoxZone,
  entryBench: { x: 4.65, z: -2.75, w: 0.56, d: 1.85 } as BoxZone,
} as const

export type RugSpec = { id: string; x: number; z: number; w: number; d: number; base: string; accent: string; trim: string; pattern: 'observatory' | 'terracotta-arch' | 'executive' | 'lisbon-line' | 'atelier-grid' | 'clay-weave' }
export const GEMINI_RUGS: readonly RugSpec[] = [
  { id: 'gemini', x: 6.3, z: -5.3, w: 4.1, d: 3.9, base: '#e8dfd0', accent: '#587462', trim: '#384775', pattern: 'observatory' },
  { id: 'gemini-lounge', x: 10.25, z: -3.55, w: 2.75, d: 3.25, base: '#efe5d6', accent: '#c86f4c', trim: '#d9a452', pattern: 'terracotta-arch' },
]

export type PlantSpec = { id: string; x: number; z: number; kind: 'tall' | 'bush'; pot: string }
export const GEMINI_PLANTS: readonly PlantSpec[] = [
  { id: 'gemini-tree', x: 11.35, z: -7.2, kind: 'tall', pot: '#c87550' },
  { id: 'gemini-fern', x: 11.15, z: -1.85, kind: 'bush', pot: '#dfd2be' },
  { id: 'gemini-monstera', x: 5.55, z: -1.75, kind: 'bush', pot: '#c57a54' },
]

export type ArtSpec = { id: string; x: number; z: number; w: number; h: number; motif: 'celestial' | 'sunset' | 'atelier-arch' | 'botanical-grid'; frame: string }
export const GEMINI_ART: readonly ArtSpec[] = [
  { id: 'gemini-1', x: 6.25, z: -7.86, w: 1.55, h: 1.05, motif: 'celestial', frame: '#7d5639' },
  { id: 'gemini-2', x: 9.2, z: -7.9, w: 1.22, h: 1.02, motif: 'sunset', frame: '#7d5639' },
]

/** Candeeiro de arco do recanto de leitura (o de secretária está na própria secretária). */
export const GEMINI_FLOOR_LAMP: Vec = { x: 11.28, z: -5.25 }

/** Lugares à mesa grande (a mesa está centrada em 0, 4.5). */
export const MEETING_SEATS: Record<Agent, { seat: Vec; face: Vec }> = {
  muse: { seat: { x: 0, z: 2.6 }, face: { x: 0, z: 4.5 } },
  claude: { seat: { x: -2.6, z: 4.5 }, face: { x: 0, z: 4.5 } },
  gemini: { seat: { x: 2.6, z: 4.5 }, face: { x: 0, z: 4.5 } },
}

/** Lugares no lounge (sofá e máquina do café). */
export const LOUNGE_SPOTS: Record<Agent, { seat: Vec; face: Vec }> = {
  muse: { seat: { x: 6.6, z: 6.85 }, face: { x: 6.6, z: 4 } },
  claude: { seat: { x: 8, z: 6.85 }, face: { x: 8, z: 4 } },
  gemini: { seat: { x: 9.4, z: 6.85 }, face: { x: 9.4, z: 4 } },
}

/** Volta de quem passeia no lounge: entre a bancada do café e a mesa redonda, à volta dos lugares de pausa. */
export const LOUNGE_WALK: readonly Vec[] = [{ x: 5.1, z: 2.7 }, { x: 5.1, z: 4.2 }, { x: 11, z: 4.2 }, { x: 10.2, z: 2.95 }]

/** Onde cada um faz a pausa de pé, por dentro da volta do passeio e virado para a frente. */
export const PAUSE_SPOTS: Record<Agent, { seat: Vec; face: Vec }> = {
  muse: { seat: { x: 6.6, z: 3.5 }, face: { x: 7.6, z: 5.5 } },
  claude: { seat: { x: 8, z: 3.5 }, face: { x: 9, z: 5.5 } },
  gemini: { seat: { x: 9.4, z: 3.5 }, face: { x: 10.4, z: 5.5 } },
}

export const KPI_WALL = { x: -12, z0: 2, z1: 7 }
/** Quadro da sala Usage, na parede do fundo. */
export const USAGE_WALL = { z: -8, x0: 12.3, x1: 16.7 }
export const USAGE_HREF = '/admin/office/usage'

export function roomOf(p: Vec): RoomId | null {
  for (const [id, r] of Object.entries(ROOMS) as [RoomId, (typeof ROOMS)[RoomId]][]) {
    if (p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1) return id
  }
  return null
}

/** Onde cada agente deve estar para um estado real; parado, conforme o descanso do turno ("leg" = troço do passeio). */
export function targetFor(agent: Agent, state: State, rest: Rest = 'sofa', leg = 0): { pos: Vec; face: Vec; room: RoomId; seated: boolean } {
  if (state === 'em_reuniao') return { pos: MEETING_SEATS[agent].seat, face: MEETING_SEATS[agent].face, room: 'reunioes', seated: true }
  if (state === 'parado' && rest === 'passeio') {
    const i = leg % LOUNGE_WALK.length
    return { pos: LOUNGE_WALK[i], face: LOUNGE_WALK[(i + 1) % LOUNGE_WALK.length], room: 'lounge', seated: false }
  }
  if (state === 'parado' && rest === 'pausa') return { pos: PAUSE_SPOTS[agent].seat, face: PAUSE_SPOTS[agent].face, room: 'lounge', seated: false }
  if (state === 'parado') return { pos: LOUNGE_SPOTS[agent].seat, face: LOUNGE_SPOTS[agent].face, room: 'lounge', seated: true }
  return { pos: DESKS[agent].seat, face: DESKS[agent].screen, room: agent, seated: true }
}

/** Caminho a pé entre dois pontos: sai pela porta, segue o corredor e entra pela porta da outra sala. */
export function pathBetween(from: Vec, to: Vec): Vec[] {
  const a = roomOf(from)
  const b = roomOf(to)
  if (a && a === b) return [from, to]
  const pts: Vec[] = [from]
  if (a) {
    const d = ROOMS[a].door
    pts.push(d, { x: d.x, z: CORRIDOR_Z })
  }
  if (b) {
    const d = ROOMS[b].door
    pts.push({ x: d.x, z: CORRIDOR_Z }, d)
  }
  pts.push(to)
  // tira pontos repetidos seguidos
  return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.z !== pts[i - 1].z)
}

/** Luz do dia em Lisboa: 0 = noite, 1 = dia pleno, com transição ao nascer e pôr do sol. */
export function daylight(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', month: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const month = g('month')
  const h = g('hour') + g('minute') / 60
  // nascer / pôr do sol aproximados em Lisboa, hora local, por mês (jan..dez)
  const RISE = [7.9, 7.6, 7.0, 7.2, 6.6, 6.2, 6.3, 6.8, 7.3, 7.7, 7.3, 7.8]
  const SET = [17.6, 18.2, 18.7, 20.2, 20.7, 21.1, 21.1, 20.6, 19.8, 19.0, 17.4, 17.2]
  const r = RISE[month - 1]
  const s = SET[month - 1]
  const ramp = 0.75
  if (h < r - ramp || h > s + ramp) return 0
  if (h < r + ramp) return (h - (r - ramp)) / (2 * ramp)
  if (h > s - ramp) return ((s + ramp) - h) / (2 * ramp)
  return 1
}
