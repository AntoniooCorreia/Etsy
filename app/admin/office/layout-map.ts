import type { Agent, State } from '@/lib/team-shared'

/**
 * Planta do Office (AntonioLabHQ), em unidades do mundo: x da esquerda para a direita, z de trás para a frente.
 * A mesma planta serve a vista 2D (vista de cima) e a cena 3D, para ficarem iguais.
 *
 *   z=-8 ┌──────────┬──────────┬──────────┬───────┐
 *        │  Muse    │  Claude  │  Gemini  │       │   gabinetes (gestão / estúdio de produção / laboratório)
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
  muse: { label: 'Muse', sub: 'Gestão', x0: -12, x1: -4, z0: -8, z1: -1, door: { x: -8, z: -1 }, floor: '#e9e4da' },
  claude: { label: 'Claude', sub: 'Estúdio de produção', x0: -4, x1: 4, z0: -8, z1: -1, door: { x: 0, z: -1 }, floor: '#f1e6dc' },
  gemini: { label: 'Gemini', sub: 'Laboratório', x0: 4, x1: 12, z0: -8, z1: -1, door: { x: 8, z: -1 }, floor: '#e3e7f3' },
  atrio: { label: 'Átrio', sub: 'KPIs da loja', x0: -12, x1: -4, z0: 1, z1: 8, door: { x: -8, z: 1 }, floor: '#e6ebe8' },
  reunioes: { label: 'Sala de reuniões', sub: 'Mesa grande', x0: -4, x1: 4, z0: 1, z1: 8, door: { x: 0, z: 1 }, floor: '#ece7dd' },
  lounge: { label: 'Lounge', sub: 'Café', x0: 4, x1: 12, z0: 1, z1: 8, door: { x: 8, z: 1 }, floor: '#efe5d6' },
  // ninguém trabalha aqui: a sala é do quadro; entra-se pelo fundo do corredor
  usage: { label: 'Usage', sub: 'Uso e limites', x0: 12, x1: 17, z0: -8, z1: 8, door: { x: CORRIDOR_END, z: CORRIDOR_Z }, floor: '#e2e3ee' },
}

/** Secretária de cada um: onde fica sentado (seat) e para onde olha (o ecrã). */
export const DESKS: Record<Agent, { seat: Vec; screen: Vec }> = {
  muse: { seat: { x: -8, z: -4.2 }, screen: { x: -8, z: -6 } },
  claude: { seat: { x: 0, z: -4.2 }, screen: { x: 0, z: -6 } },
  gemini: { seat: { x: 8, z: -4.2 }, screen: { x: 8, z: -6 } },
}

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

/** Onde cada agente deve estar para um estado real. */
export function targetFor(agent: Agent, state: State): { pos: Vec; face: Vec; room: RoomId; seated: boolean } {
  if (state === 'em_reuniao') return { pos: MEETING_SEATS[agent].seat, face: MEETING_SEATS[agent].face, room: 'reunioes', seated: true }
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
