'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { AGENTS, AUTHOR_LABEL, type Agent } from '@/lib/team-shared'
import { FLOOR, KPI_WALL, LOUNGE_WALK, ROOMS, USAGE_HREF, USAGE_WALL, daylight, type RoomId, type Vec } from './layout-map'
import { bubbleText } from './helpers'
import { panelId, triggerLabel } from './jobs'
import { restOf } from './rest'
import type { OfficeData } from './types'
import { buildWorld, type Chair } from './3d/world'
import { buildHumanoid, disposeHumanoidMaterials, pose, type Rig } from './3d/humanoid'
import { isStanding, placeFor, routeBetween, sampleAt, smoothPath, strollStop, type Place } from './3d/places'
import { requestElevatorRide } from '../elevator-bus'

/**
 * Office em 3D (AntonioLabHQ): materiais PBR com texturas geradas no browser, luz de ambiente,
 * sol com sombras suaves, anti-aliasing e avatares articulados que andam, se sentam e se levantam.
 *
 * Desempenho:
 *  - desenha só quando alguma coisa mexe (andar, sentar, escrever, câmara); com tudo parado, 0 frames;
 *  - o mobiliário fixo é juntado numa malha por material;
 *  - as sombras só se recalculam quando um avatar ou uma cadeira se mexe;
 *  - qualidade adaptativa: alta → média → baixa se os frames ficarem lentos (ou escolhida à mão).
 * A sala de cada avatar vem SÓ do estado real comunicado pelo agente (placeFor); o relógio só escolhe como descansa no lounge.
 */

export type Quality = 'auto' | 'alta' | 'media' | 'baixa'
type Tier = 'alta' | 'media' | 'baixa'
/**
 * alta: tudo (relevo nos materiais, reflexos do ambiente, sombras dos avatares em movimento, candeeiros reais à noite).
 * média: sombras do mobiliário fixas (calculadas uma vez), avatares com sombra de contacto, sem candeeiros reais.
 * baixa: sem sombras projetadas, sem relevo nem reflexos do ambiente (o céu compensa a luz).
 */
type TierCfg = { dpr: number; shadows: boolean; avatarShadows: boolean; shadowSize: number; fps: number; normals: boolean; env: boolean; lamps: boolean; label: string }
const TIERS: Record<Tier, TierCfg> = {
  alta: { dpr: 2, shadows: true, avatarShadows: true, shadowSize: 2048, fps: 60, normals: true, env: true, lamps: true, label: 'alta' },
  media: { dpr: 1.25, shadows: true, avatarShadows: false, shadowSize: 1024, fps: 60, normals: true, env: true, lamps: false, label: 'média' },
  baixa: { dpr: 1, shadows: false, avatarShadows: false, shadowSize: 512, fps: 30, normals: false, env: false, lamps: false, label: 'baixa' },
}
/** Um intervalo entre frames acima disto (somado ao esperado), de forma sustentada, faz descer a qualidade (modo automático). */
const SLOW_MS: Record<Tier, number> = { alta: 12, media: 20, baixa: Infinity }
const SLOW_SAMPLES = 20

/** Cantos do painel de KPIs (os mesmos números do kpiBoard em 3d/world.ts), para pôr a ligação por cima dele. */
const KPI_H = (KPI_WALL.z1 - KPI_WALL.z0) * (360 / 640)
const KPI_CORNERS = [[1, KPI_WALL.z0], [1, KPI_WALL.z1], [-1, KPI_WALL.z1], [-1, KPI_WALL.z0]].map(
  ([up, z]) => new THREE.Vector3(KPI_WALL.x + 0.6, 1.55 + (up * KPI_H) / 2, z),
)

/** Pontos que têm de caber na janela no computador: a laje, o topo das paredes, o elevador, a estante do Muse e os dois quadros. */
const FIT_POINTS = [
  ...[FLOOR.minX - 0.4, FLOOR.maxX + 0.4].flatMap((x) => [FLOOR.minZ - 0.4, FLOOR.maxZ + 0.4].flatMap((z) => [-0.4, 1.1].map((y) => new THREE.Vector3(x, y, z)))),
  ...KPI_CORNERS,
  new THREE.Vector3(FLOOR.minX - 1.7, 2.95, -1.25),
  new THREE.Vector3(FLOOR.minX - 1.7, 2.95, 1.25),
  new THREE.Vector3(FLOOR.minX, 2.3, FLOOR.minZ),
  new THREE.Vector3(-10.5, 2.3, FLOOR.minZ),
  new THREE.Vector3(USAGE_WALL.x0, 3.2, USAGE_WALL.z + 0.2),
  new THREE.Vector3(USAGE_WALL.x1, 3.2, USAGE_WALL.z + 0.2),
]
/** Folga à volta da cena, em px: em cima cabe a frase da pessoa e o «Abrir Usage». */
const FIT_PAD = { x: 14, top: 34, bottom: 14 }
/** Até esta largura do ecrã fica o enquadramento do telemóvel (o mesmo limite do mobile.css). */
const PHONE = '(max-width: 760px)'
/** Rotação da câmara no computador: mais de frente do que no telemóvel, para a planta ficar larga como a janela. */
const WIDE_AZIMUTH = THREE.MathUtils.degToRad(29)
/** Teto de pixels desenhados: a cena maior não pode pedir muito mais à placa gráfica do que a anterior. */
const MAX_PIXELS = 4e6

const WALK = 1.3 // m/s
const STRIDE = 1.35 // m por ciclo de passada (dois passos)
const SIT_S = 0.95 // s para sentar ou levantar
const STROLL = 0.75 // m/s, a passear no lounge
const EMOTE_S = 4 // s de cada gesto na pausa
const SCOOT_S = 0.6 // s para rolar a cadeira
const TYPE_FPS = 24 // basta para os dedos no teclado

type Mode = 'seated' | 'scootOut' | 'rising' | 'walking' | 'turning' | 'sitting' | 'scootIn' | 'standing'

type Ctl = {
  agent: Agent
  rig: Rig
  bubble: HTMLButtonElement
  place: Place | null
  pending: Place | null
  mode: Mode
  t: number // progresso do modo atual (s)
  pos: Vec
  heading: number
  sit: number
  phase: number
  stride: number
  speed: number
  path: ReturnType<typeof smoothPath> | null
  dist: number
  typing: boolean
  type: number
  lean: number
  look: number
  lookTarget: number
  nextFidget: number
  chair: Chair | null
  /** de pé: hora (s) da próxima ação (gesto ou troço do passeio), quantas já fez e força do gesto */
  until: number
  turn: number
  emote: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)
const angTo = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

type Props = { data: OfficeData; /** turno de descanso (rest.ts) */ slot: number; quality?: Quality; open: Agent | null; onPick: (a: Agent, from: HTMLElement) => void }

export default function Office3D({ data, slot, quality = 'auto', open, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ apply: (d: OfficeData, slot: number) => void; setQuality: (q: Quality) => void; setOpen: (a: Agent | null) => void } | null>(null)
  const latest = useRef<OfficeData>(data)
  const latestSlot = useRef(slot)
  const latestQ = useRef<Quality>(quality)
  const pick = useRef(onPick)
  const router = useRouter()
  const openUsage = useRef(() => router.push(USAGE_HREF))

  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    // luz de ambiente baseada em imagem (sala neutra gerada pelo three.js, sem descarregar nada)
    const pmrem = new THREE.PMREMGenerator(renderer)
    // sem o desfoque inicial (sigma 0): a cadeia de mipmaps do PMREM já suaviza; poupa ~0,3 s no arranque
    // e a imagem fica igual (diferença média medida: 0,08 em 255 por canal)
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0)
    pmrem.dispose()
    scene.environment = envRT.texture
    scene.environmentIntensity = 0.4

    const VIEW = 19
    const CX = (FLOOR.minX + FLOOR.maxX) / 2 // centro da planta
    const camera = new THREE.OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, 0.1, 200)
    camera.position.set(CX + 20, 22, 24)
    const phone = window.matchMedia(PHONE)
    if (!phone.matches) {
      const r = Math.hypot(20, 24)
      camera.position.set(CX + r * Math.sin(WIDE_AZIMUTH), 22, r * Math.cos(WIDE_AZIMUTH))
    }
    camera.lookAt(CX, 0, 0)
    // caixa da cena vista pela câmara inicial (unidades do mundo, com 0,0 no centro da planta)
    camera.updateMatrixWorld()
    const fit = new THREE.Box3().setFromPoints(FIT_POINTS.map((p) => p.clone().applyMatrix4(camera.matrixWorldInverse)))

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(CX, 0, 0)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minZoom = 0.8
    controls.maxZoom = 3.2
    controls.minPolarAngle = 0.45
    controls.maxPolarAngle = 1.15
    controls.zoomSpeed = 0.8
    controls.rotateSpeed = 0.6
    controls.zoomToCursor = true
    // a cena ocupa quase a janela toda: sem zoom, a roda do rato desce e sobe a página em vez de ficar presa aqui.
    // Aproxima quando a cena está toda à vista e se roda para cima, ou em qualquer altura com o gesto de beliscar (Ctrl).
    let pageScrollAt = -Infinity
    const onWheel = (e: WheelEvent) => {
      if (!el.contains(e.target as Node)) {
        pageScrollAt = e.timeStamp
        return
      }
      if (e.ctrlKey || camera.zoom > 1.001) return
      const gliding = e.timeStamp - pageScrollAt < 250 // o resto do mesmo gesto continua a ser da página
      if (e.deltaY < 0 && el.getBoundingClientRect().top >= 0 && !gliding) return
      pageScrollAt = e.timeStamp
      e.stopPropagation()
    }
    window.addEventListener('wheel', onWheel, { capture: true, passive: true })

    // luz: céu, sol com sombras suaves e candeeiros (à noite)
    const hemi = new THREE.HemisphereLight('#eef3ff', '#b9ab95', 0.45)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight('#fff1dc', 3.4)
    sun.position.set(CX - 13, 21, -3)
    sun.target.position.set(CX, 0, 0)
    sun.shadow.camera.left = -17
    sun.shadow.camera.right = 17
    sun.shadow.camera.top = 13
    sun.shadow.camera.bottom = -13
    sun.shadow.camera.near = 5
    sun.shadow.camera.far = 60
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.025
    sun.shadow.radius = 4
    scene.add(sun, sun.target)
    const lamps = [
      new THREE.PointLight('#ffca86', 0, 12, 1.5),
      new THREE.PointLight('#ffd7a8', 0, 11, 1.6),
      new THREE.PointLight('#ffd7a8', 0, 11, 1.6),
      new THREE.PointLight('#ffd7a8', 0, 11, 1.6),
      new THREE.PointLight('#ffd7a8', 0, 11, 1.6),
      new THREE.PointLight('#ffcf87', 0, 9, 1.6),
    ]
    const lampAt: [number, number, number][] = [[-7.4, 2.25, -4.8], [0, 2.3, -4.5], [8, 2.3, -4.5], [0, 2.3, 4.5], [8, 2.3, 5.2], [FLOOR.minX + 0.7, 2.35, 0]]
    lamps.forEach((l, i) => {
      l.position.set(...lampAt[i])
      scene.add(l)
    })

    const built = buildWorld()
    scene.add(built.world)

    // avatares
    const overlay = document.createElement('div')
    overlay.className = 'office3d-overlay'
    el.appendChild(overlay)
    const hud = document.createElement('div')
    hud.className = 'office3d-hud'
    el.appendChild(hud)
    const ctls = {} as Record<Agent, Ctl>
    for (const a of AGENTS) {
      const rig = buildHumanoid(a)
      scene.add(rig.root)
      // a frase por cima da pessoa abre os trabalhos dela
      const bubble = document.createElement('button')
      bubble.type = 'button'
      bubble.className = 'bubble3d'
      bubble.addEventListener('click', () => pick.current(a, bubble))
      overlay.appendChild(bubble)
      ctls[a] = {
        agent: a, rig, bubble, place: null, pending: null, mode: 'seated', t: 0, pos: { x: 0, z: 0 }, heading: 0, sit: 1,
        phase: 0, stride: 0, speed: 0, path: null, dist: 0, typing: false, type: 0, lean: 0, look: 0, lookTarget: 0,
        nextFidget: 3 + Math.random() * 4, chair: null, until: 0, turn: 0, emote: 0,
      }
    }
    const labels = (Object.keys(ROOMS) as RoomId[]).map((id) => {
      const r = ROOMS[id]
      const div = document.createElement('div')
      div.className = 'room3d-label'
      div.innerHTML = `<b></b><span></span>`
      div.querySelector('b')!.textContent = r.label
      div.querySelector('span')!.textContent = r.sub
      overlay.appendChild(div)
      return { div, at: new THREE.Vector3((r.x0 + r.x1) / 2, 0.05, r.z1 - 0.7) }
    })

    // a parede de KPIs é uma ligação para o quadro, por cima do painel (as frases das pessoas ficam à frente)
    const kpiLink = document.createElement('a')
    kpiLink.href = '#quadro-kpis'
    kpiLink.className = 'kpi3d'
    kpiLink.draggable = false
    kpiLink.setAttribute('aria-label', 'Abrir o quadro de KPIs')
    kpiLink.innerHTML = '<span>Abrir KPIs</span>'
    overlay.prepend(kpiLink)

    // quadro da sala Usage: a etiqueta é um link (teclado incluído) e o próprio quadro também se pode carregar
    const usageLink = document.createElement('a')
    usageLink.href = USAGE_HREF
    usageLink.className = 'bubble3d board3d'
    usageLink.textContent = 'Abrir Usage'
    usageLink.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return
      e.preventDefault()
      openUsage.current()
    })
    overlay.appendChild(usageLink)
    const usageAt = new THREE.Vector3((USAGE_WALL.x0 + USAGE_WALL.x1) / 2, 3.9, USAGE_WALL.z + 0.2)

    // tooltip/botão HTML acessível sobre o elevador 3D (ao lado do escritório do Muse)
    let elevHovered = false
    let elevBtnHovered = false
    let elevActivated = false
    const rideToTrading = () => {
      if (elevActivated) return
      elevActivated = true
      wake()
      requestElevatorRide('etsy')
      window.setTimeout(() => {
        elevActivated = false
        wake()
      }, 1500)
    }
    const elevTip = document.createElement('button')
    elevTip.type = 'button'
    elevTip.className = 'elev3d-tip'
    elevTip.textContent = '▲ Subir ao Trading Floor'
    elevTip.setAttribute('aria-label', 'Elevador ao lado do escritório do Muse: subir ao Trading Floor')
    elevTip.addEventListener('mouseenter', () => {
      elevBtnHovered = true
      elevTip.classList.add('on')
      wake()
    })
    elevTip.addEventListener('mouseleave', () => {
      elevBtnHovered = false
      if (!elevHovered) elevTip.classList.remove('on')
      wake()
    })
    elevTip.addEventListener('click', (e) => {
      e.preventDefault()
      rideToTrading()
    })
    overlay.appendChild(elevTip)

    const ray = new THREE.Raycaster()
    const hitBoard = (e: PointerEvent): 'elevator' | 'usage' | 'kpi' | null => {
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      if (ray.intersectObject(built.elevator.hitMesh).length > 0) return 'elevator'
      if (ray.intersectObject(built.usageMesh).length > 0) return 'usage'
      if (ray.intersectObject(built.museChalkboardMesh).length > 0) return 'kpi'
      return null
    }
    const openKpis = () => {
      const target = document.getElementById('quadro-kpis')
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        target.focus({ preventScroll: true })
      }
      if (window.location.hash !== '#quadro-kpis') window.location.hash = '#quadro-kpis'
    }
    // só conta como clique se o rato/dedo não arrastou a câmara (distância < 6px e tempo < 380ms)
    let down: { x: number; y: number; t: number } | null = null
    renderer.domElement.addEventListener('pointerdown', (e) => (down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null))
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 380) {
        const hit = hitBoard(e)
        if (hit === 'elevator') rideToTrading()
        else if (hit === 'usage') openUsage.current()
        else if (hit === 'kpi') openKpis()
      }
      down = null
    })
    renderer.domElement.addEventListener('pointermove', (e) => {
      if (e.buttons) return
      const hit = hitBoard(e)
      renderer.domElement.style.cursor = hit ? 'pointer' : ''
      const overElev = hit === 'elevator'
      if (overElev !== elevHovered) {
        elevHovered = overElev
        elevTip.classList.toggle('on', elevHovered || elevBtnHovered)
        wake()
      }
    })
    renderer.domElement.addEventListener('pointerleave', () => {
      if (elevHovered) {
        elevHovered = false
        elevTip.classList.toggle('on', elevBtnHovered)
        wake()
      }
    })

    /* ---------------- qualidade ---------------- */
    let pref: Quality = latestQ.current
    let tier: Tier = pref === 'auto' ? 'alta' : pref
    const slow: number[] = []
    let lampsOn = true
    let envBoost = 0
    let light = 1
    const materials = new Set<THREE.MeshStandardMaterial>()
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) if (m instanceof THREE.MeshStandardMaterial) materials.add(m)
    })
    // sem candeeiros reais, a noite fica com luz morna das lâmpadas (emissivas) e do céu
    const applyLight = () => {
      const night = 1 - light
      // de dia os candeeiros estão a 0: escondê-los poupa o cálculo de 5 luzes em cada pixel, sem mudar a imagem
      const lampsVisible = lampsOn && night > 0.02
      if (lamps[0].visible !== lampsVisible) {
        for (const l of lamps) l.visible = lampsVisible
        scene.traverse((o) => o instanceof THREE.Mesh && ((o.material as THREE.Material).needsUpdate = true))
      }
      hemi.intensity = 0.3 + 0.25 * light + envBoost + (lampsOn ? 0 : night * 0.35)
      hemi.color.set(light > 0.5 ? '#eef3ff' : lampsOn ? '#9fb0e6' : '#c9b9a6')
      sun.intensity = 0.35 + 3.05 * light
      sun.color.set(light > 0.5 ? '#fff1dc' : '#8fa2ff')
      scene.environmentIntensity = 0.22 + 0.2 * light
      for (const l of lamps) l.intensity = night * 3.5
      built.lampShade.emissiveIntensity = night * 1.2
      built.drawLisbon(light)
      scene.background = new THREE.Color().lerpColors(new THREE.Color('#1d2433'), new THREE.Color('#e9ece8'), light)
    }
    const live = new Set<THREE.Material>([...Object.values(built.screens).flat(), built.lampShade])
    const lamCache = new Map<THREE.MeshStandardMaterial, THREE.MeshLambertMaterial>()
    const swaps = new Map<THREE.Mesh, { std: THREE.MeshStandardMaterial; lam: THREE.MeshLambertMaterial }>()
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return
      const m = o.material
      if (m.transparent || live.has(m) || m.userData.board) return
      let lam = lamCache.get(m)
      if (!lam) {
        lam = new THREE.MeshLambertMaterial({ color: m.color, map: m.map, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity, vertexColors: m.vertexColors, side: m.side })
        lamCache.set(m, lam)
      }
      swaps.set(o, { std: m, lam })
    })
    const setTier = (t: Tier) => {
      tier = t
      const q = TIERS[t]
      const wasShadows = renderer.shadowMap.enabled
      renderer.shadowMap.enabled = q.shadows
      sun.castShadow = q.shadows
      if (sun.shadow.mapSize.x !== q.shadowSize) {
        sun.shadow.mapSize.set(q.shadowSize, q.shadowSize)
        sun.shadow.map?.dispose()
        sun.shadow.map = null
      }
      for (const a of AGENTS) {
        ctls[a].rig.blob.visible = !q.avatarShadows
        for (const m of ctls[a].rig.meshes) m.castShadow = q.avatarShadows
      }
      for (const c of built.chairs.values()) c.obj.traverse((o) => (o.castShadow = q.avatarShadows))
      // relevo (normal maps) e reflexos do ambiente só onde a máquina aguenta
      for (const m of materials) {
        const n = (m.userData.normal ??= m.normalMap ?? null) as THREE.Texture | null
        const want = q.normals ? n : null
        if (m.normalMap !== want) {
          m.normalMap = want
          m.needsUpdate = true
        }
      }
      scene.environment = q.env ? envRT.texture : null
      // na qualidade baixa, materiais simples (Lambert) em vez de PBR: muito menos trabalho por pixel
      for (const [mesh, pair] of swaps) mesh.material = q.env ? pair.std : pair.lam
      if (wasShadows !== q.shadows) scene.traverse((o) => o instanceof THREE.Mesh && ((o.material as THREE.Material).needsUpdate = true))
      lampsOn = q.lamps
      envBoost = q.env ? 0 : 0.3
      applyLight()
      renderer.shadowMap.needsUpdate = true
      hud.textContent = `Qualidade ${q.label}${pref === 'auto' ? ' (automática)' : ''}`
      slow.length = 0
      size()
    }

    /* ---------------- dados reais ---------------- */
    let first = true
    const apply = (d: OfficeData, slot: number) => {
      built.drawKpi(d.kpis)
      built.drawTV(d.now)
      built.drawUsage(d.usage)
      light = daylight(new Date(d.now))
      applyLight()
      for (const p of d.presence) {
        const c = ctls[p.agent]
        const live = p.signal === 'descanso' || d.tokens[p.agent]
        const working = p.signal === 'vivo' && live && (p.state === 'a_trabalhar' || p.state === 'a_rever')
        for (const sm of built.screens[p.agent]) sm.emissiveIntensity = working ? 1.15 : 0
        c.bubble.textContent = `${AUTHOR_LABEL[p.agent]} · ${bubbleText(p, d, slot)}`
        c.bubble.setAttribute('aria-label', triggerLabel(p.agent, bubbleText(p, d, slot)))
        c.bubble.classList.toggle('off', !live)
        c.bubble.classList.toggle('review', live && p.state === 'a_rever')
        c.typing = working && p.state === 'a_trabalhar'
        // a sala vem só do estado real (shownPresence põe "parado" em quem não está a trabalhar)
        const target = placeFor(p.agent, p.state, restOf(p.agent, slot))
        if (first) {
          c.place = target
          c.chair = built.chairs.get(target.key) ?? null
          c.pos = { ...(target.scoot ?? target.seat) }
          c.heading = angTo(target.seat, target.face)
          c.turn = 0
          c.until = performance.now() / 1000 + 1
          c.mode = isStanding(target) ? 'standing' : 'seated'
          c.sit = isStanding(target) ? 0 : 1
          if (c.chair) c.chair.obj.position.set(c.pos.x, 0, c.pos.z)
        } else if (target.key !== (c.pending ?? c.place)?.key) {
          retarget(c, target)
        }
      }
      first = false
      renderer.shadowMap.needsUpdate = true
      wake()
    }

    /** Novo destino: levanta-se (se estiver sentado) e anda até lá; se já ia a andar, muda de caminho. */
    function retarget(c: Ctl, target: Place) {
      if (c.place && target.key === c.place.key && c.mode !== 'walking' && c.mode !== 'turning') {
        c.pending = null
        return
      }
      c.pending = target
      if (c.mode === 'seated') {
        c.mode = c.place?.scoot ? 'scootOut' : 'rising'
        c.t = 0
      } else if (c.mode === 'sitting' || c.mode === 'scootIn') {
        c.mode = 'rising'
        c.t = (1 - c.sit) * SIT_S
      } else if (c.mode === 'standing') {
        const from = c.place
        c.place = null
        startWalk(c, from)
      } else if (c.mode === 'walking' || c.mode === 'turning') {
        startWalk(c, null)
      }
    }

    function startWalk(c: Ctl, from: Place | null) {
      const to = c.pending!
      c.path = smoothPath(routeBetween(c.pos, from, to))
      c.dist = 0
      c.mode = 'walking'
      c.chair = null
    }

    /* ---------------- animação ---------------- */
    function step(dt: number, now: number) {
      let moving = false
      let typing = false
      let next = Infinity
      for (const a of AGENTS) {
        const c = ctls[a]
        c.t += dt
        const place = c.place
        switch (c.mode) {
          case 'scootOut': {
            const k = ease(clamp01(c.t / SCOOT_S))
            const from = place!.scoot!
            c.pos = { x: from.x + (place!.seat.x - from.x) * k, z: from.z + (place!.seat.z - from.z) * k }
            if (c.chair) c.chair.obj.position.set(c.pos.x, 0, c.pos.z)
            moving = true
            if (c.t >= SCOOT_S) {
              c.mode = 'rising'
              c.t = 0
            }
            break
          }
          case 'rising': {
            c.sit = 1 - clamp01(c.t / SIT_S)
            if (place) {
              const k = ease(1 - c.sit)
              c.pos = { x: place.seat.x + (place.stand.x - place.seat.x) * k, z: place.seat.z + (place.stand.z - place.seat.z) * k }
            }
            c.type = Math.max(0, c.type - dt * 3)
            c.lean = Math.max(0, c.lean - dt * 2)
            moving = true
            if (c.sit <= 0) {
              const from = c.place
              c.place = null
              startWalk(c, from)
            }
            break
          }
          case 'walking': {
            const path = c.path!
            const left = path.length - c.dist
            const want = Math.min(c.pending?.kind === 'passeio' ? STROLL : WALK, Math.sqrt(2 * 1.2 * Math.max(0, left)) + 0.15)
            c.speed += Math.sign(want - c.speed) * Math.min(Math.abs(want - c.speed), 2.4 * dt)
            c.dist = Math.min(path.length, c.dist + c.speed * dt)
            const s = sampleAt(path, c.dist)
            const look = sampleAt(path, Math.min(path.length, c.dist + 0.35))
            c.pos = s.pos
            const desired = angTo(s.pos, look.pos)
            if (Math.hypot(look.pos.x - s.pos.x, look.pos.z - s.pos.z) > 0.01) {
              const diff = wrap(desired - c.heading)
              c.heading += Math.sign(diff) * Math.min(Math.abs(diff), 6 * dt)
            }
            c.phase += ((2 * Math.PI) / STRIDE) * c.speed * dt
            c.stride = Math.min(1, c.speed / WALK)
            moving = true
            if (c.dist >= path.length - 0.001) {
              c.place = c.pending
              c.pending = null
              c.mode = c.place!.kind === 'passeio' ? 'standing' : 'turning'
              c.t = 0
              if (c.place!.stand === LOUNGE_WALK[0]) c.turn = 0 // o passeio começa sempre pela primeira paragem
              c.until = now + 1.5 + Math.random() * 2.5
            }
            break
          }
          case 'turning': {
            const want = angTo(c.place!.seat, c.place!.face)
            const diff = wrap(want - c.heading)
            c.heading += Math.sign(diff) * Math.min(Math.abs(diff), 3.2 * dt)
            // passinhos no lugar enquanto se vira
            c.phase += 6 * dt
            c.stride = Math.max(0.18 * Math.min(1, Math.abs(diff) * 2), c.stride - dt * 3)
            c.speed = 0
            moving = true
            if (Math.abs(diff) < 0.03 && c.stride < 0.2) {
              c.heading = want
              c.mode = isStanding(c.place!) ? 'standing' : 'sitting'
              c.t = 0
              c.chair = built.chairs.get(c.place!.key) ?? null
            }
            break
          }
          case 'sitting': {
            c.sit = clamp01(c.t / SIT_S)
            c.stride = Math.max(0, c.stride - dt * 3)
            const p = c.place!
            const k = ease(c.sit)
            c.pos = { x: p.stand.x + (p.seat.x - p.stand.x) * k, z: p.stand.z + (p.seat.z - p.stand.z) * k }
            moving = true
            if (c.sit >= 1) {
              c.mode = p.scoot ? 'scootIn' : 'seated'
              c.t = 0
            }
            break
          }
          case 'scootIn': {
            const p = c.place!
            const k = ease(clamp01(c.t / SCOOT_S))
            c.pos = { x: p.seat.x + (p.scoot!.x - p.seat.x) * k, z: p.seat.z + (p.scoot!.z - p.seat.z) * k }
            if (c.chair) c.chair.obj.position.set(c.pos.x, 0, c.pos.z)
            moving = true
            if (c.t >= SCOOT_S) c.mode = 'seated'
            break
          }
          case 'standing': {
            // descansa parado e, de vez em quando, faz um gesto ou segue para a paragem seguinte
            if (c.stride > 0) moving = true
            if (now >= c.until) {
              if (c.place!.kind === 'passeio') {
                c.pending = strollStop(a, ++c.turn)
                c.place = null
                startWalk(c, null)
                moving = true
              } else if (now < c.until + EMOTE_S) {
                c.emote = clamp01(Math.sin((Math.PI * (now - c.until)) / EMOTE_S) * 1.8)
                moving = true
              } else {
                c.turn++
                c.until = now + 3 + Math.random() * 3
              }
            }
            break
          }
          case 'seated': {
            const p = c.place!
            const wantType = c.typing && p.kind === 'desk' ? 1 : 0
            const wantLean = p.kind === 'sofa' ? 1 : 0
            if (Math.abs(c.type - wantType) > 0.001 || Math.abs(c.lean - wantLean) > 0.001) moving = true
            c.type += Math.sign(wantType - c.type) * Math.min(Math.abs(wantType - c.type), dt * 2)
            c.lean += Math.sign(wantLean - c.lean) * Math.min(Math.abs(wantLean - c.lean), dt * 1.5)
            if (wantType) typing = true
            break
          }
        }
        // pequenos gestos sentado (olhar para o lado): rajadas curtas, não um ciclo contínuo
        const seatedIdle = c.mode === 'seated' && !c.typing
        c.nextFidget -= dt
        if (seatedIdle && c.nextFidget <= 0) {
          c.lookTarget = c.lookTarget ? 0 : (Math.random() - 0.5) * 1.1
          c.nextFidget = 4 + Math.random() * 6
        }
        if (!seatedIdle) c.lookTarget = 0
        const ld = c.lookTarget - c.look
        if (Math.abs(ld) > 0.002) {
          c.look += Math.sign(ld) * Math.min(Math.abs(ld), dt * 1.4)
          moving = true
        }
        if (c.mode === 'standing') next = Math.min(next, c.until)
        // fora do gesto os braços baixam (também se for chamado a trabalhar a meio)
        if (c.emote > 0 && (c.mode !== 'standing' || now < c.until)) {
          c.emote = Math.max(0, c.emote - dt * 3)
          moving = true
        }
        if (c.mode !== 'walking' && c.mode !== 'turning') c.stride = Math.max(0, c.stride - dt * 3)

        const hipY = c.place?.hipY ?? c.pending?.hipY ?? 0.55
        pose(c.rig, { sit: c.sit, phase: c.phase, stride: c.stride, type: c.type, lean: c.lean, hipY, t: now, look: c.look, emote: c.emote, gesture: c.turn % 2 ? 'acenar' : 'esticar' })
        c.rig.root.position.set(c.pos.x, 0, c.pos.z)
        c.rig.root.rotation.y = c.heading
      }
      return { moving, typing, next }
    }

    /* ---------------- desenho ---------------- */
    const size = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[tier].dpr, Math.max(1, Math.sqrt(MAX_PIXELS / (w * h)))))
      renderer.setSize(w, h, false)
      if (phone.matches) {
        const aspect = w / h
        const k = 0.5
        camera.left = -VIEW * aspect * k
        camera.right = VIEW * aspect * k
        camera.top = VIEW * k
        camera.bottom = -VIEW * k
      } else {
        // a planta inteira o maior possível, centrada na área livre; a escala é igual nos dois eixos (não estica)
        const unit = Math.max((fit.max.x - fit.min.x) / (w - 2 * FIT_PAD.x), (fit.max.y - fit.min.y) / (h - FIT_PAD.top - FIT_PAD.bottom))
        const cx = (fit.min.x + fit.max.x) / 2
        const cy = (fit.min.y + fit.max.y) / 2 + ((FIT_PAD.top - FIT_PAD.bottom) / 2) * unit
        camera.left = cx - (w / 2) * unit
        camera.right = cx + (w / 2) * unit
        camera.top = cy + (h / 2) * unit
        camera.bottom = cy - (h / 2) * unit
      }
      camera.updateProjectionMatrix()
      wake()
    }

    const v = new THREE.Vector3()
    const placeOverlay = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      for (const l of labels) {
        v.copy(l.at).project(camera)
        l.div.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
      }
      const wall = KPI_CORNERS.map((c) => {
        v.copy(c).project(camera)
        return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
      })
      const left = Math.min(...wall.map((p) => p.x))
      const top = Math.min(...wall.map((p) => p.y))
      // fora do ecrã não recebe foco (há a ligação na barra por cima)
      kpiLink.style.visibility = left + 24 > w || Math.max(...wall.map((p) => p.x)) < 24 ? 'hidden' : 'visible'
      kpiLink.style.transform = `translate(${left}px, ${top}px)`
      kpiLink.style.width = `${Math.max(...wall.map((p) => p.x)) - left}px`
      kpiLink.style.height = `${Math.max(...wall.map((p) => p.y)) - top}px`
      kpiLink.style.clipPath = `polygon(${wall.map((p) => `${p.x - left}px ${p.y - top}px`).join(',')})`
      v.copy(usageAt).project(camera)
      usageLink.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
      v.copy(built.elevator.anchorWorld).project(camera)
      const ex = ((v.x + 1) / 2) * w
      const ey = ((1 - v.y) / 2) * h
      elevTip.style.visibility = ex < -40 || ex > w + 40 ? 'hidden' : 'visible'
      elevTip.style.transform = `translate(-50%, -100%) translate(${Math.max(82, Math.min(w - 82, ex))}px, ${Math.max(34, ey)}px)`
      const placed: { x: number; y: number }[] = []
      const pts = AGENTS.map((a) => {
        const c = ctls[a]
        c.rig.head.getWorldPosition(v)
        v.y += 0.45
        v.project(camera)
        return { c, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
      }).sort((p, q) => q.y - p.y)
      for (const p of pts) {
        let y = p.y
        while (placed.some((o) => Math.abs(o.x - p.x) < 200 && Math.abs(o.y - y) < 26)) y -= 28
        placed.push({ x: p.x, y })
        p.c.bubble.style.transform = `translate(-50%, -100%) translate(${p.x}px, ${y}px)`
      }
    }

    let raf = 0
    let nap: ReturnType<typeof setTimeout> | undefined
    let last = 0
    let clock = performance.now()
    let controlsMoving = false
    let sleeping = true
    let prevMoving = false
    let prevTyping = false
    controls.addEventListener('start', () => {
      controlsMoving = true
      wake()
    })
    controls.addEventListener('end', () => {
      controlsMoving = false
    })
    controls.addEventListener('change', () => wake())

    function wake() {
      clearTimeout(nap)
      if (sleeping) {
        sleeping = false
        clock = performance.now()
        raf = requestAnimationFrame(loop)
      }
    }
    function loop(now: number) {
      if (document.visibilityState !== 'visible') {
        sleeping = true
        return
      }
      const cap = prevMoving || controlsMoving ? TIERS[tier].fps : TYPE_FPS
      if (now - last < 1000 / cap - 1) {
        raf = requestAnimationFrame(loop)
        return
      }
      const interval = now - last
      const dt = Math.min(0.25, (now - clock) / 1000)
      clock = now
      last = now
      const { moving: agentsMoving, typing, next } = step(dt, now / 1000)
      const elevMoving = built.elevator.update(dt, elevHovered || elevBtnHovered, elevActivated)
      const moving = agentsMoving || elevMoving
      const cam = controls.update() || controlsMoving
      if (moving && TIERS[tier].avatarShadows) renderer.shadowMap.needsUpdate = true
      const t0 = performance.now()
      renderer.render(scene, camera)
      const cpu = performance.now() - t0
      placeOverlay()
      // qualidade automática: mede o intervalo entre frames enquanto há movimento contínuo
      // (andar, câmara ou dedos no teclado); conta o excesso sobre o ritmo pedido
      if (pref === 'auto' && (prevMoving || prevTyping) && (moving || typing) && interval < 2000) {
        slow.push(Math.max(interval, cpu) - 1000 / cap)
        if (slow.length >= SLOW_SAMPLES) {
          const sorted = [...slow].sort((x, y) => x - y)
          const med = sorted[Math.floor(sorted.length / 2)]
          slow.length = 0
          if (med > SLOW_MS[tier]) setTier(tier === 'alta' ? 'media' : 'baixa')
        }
      }
      prevMoving = moving || cam
      prevTyping = typing
      if (moving || typing || cam) raf = requestAnimationFrame(loop)
      else {
        // 0 frames até à próxima ação de quem descansa de pé
        sleeping = true
        if (next < Infinity) nap = setTimeout(wake, Math.max(0, next * 1000 - performance.now()) + 20)
      }
    }

    const ro = new ResizeObserver(size)
    ro.observe(el)
    const onVis = () => document.visibilityState === 'visible' && wake()
    document.addEventListener('visibilitychange', onVis)

    setTier(tier)
    apply(latest.current, latestSlot.current)
    // diagnóstico (só com localStorage office-debug=1): permite medir e inspecionar a cena
    if (localStorage.getItem('office-debug') === '1') (window as unknown as Record<string, unknown>).__office3d = { scene, camera, renderer, controls, ctls, tier: () => tier }
    api.current = {
      apply,
      setQuality: (q) => {
        pref = q
        setTier(q === 'auto' ? 'alta' : q)
      },
      setOpen: (a) => {
        for (const id of AGENTS) {
          const b = ctls[id].bubble
          b.setAttribute('aria-expanded', String(id === a))
          if (id === a) b.setAttribute('aria-controls', panelId)
          else b.removeAttribute('aria-controls')
        }
      },
    }

    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      cancelAnimationFrame(raf)
      clearTimeout(nap)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      controls.dispose()
      for (const a of AGENTS) {
        for (const m of ctls[a].rig.meshes) m.geometry.dispose()
        ctls[a].rig.blob.geometry.dispose()
        ;(ctls[a].rig.blob.material as THREE.Material).dispose()
      }
      disposeHumanoidMaterials()
      built.dispose()
      for (const l of lamCache.values()) l.dispose()
      envRT.dispose()
      sun.shadow.map?.dispose()
      renderer.dispose()
      el.innerHTML = ''
      api.current = null
    }
  }, [])

  // dados novos (assim que um estado muda): os avatares andam até ao sítio do estado real
  useEffect(() => {
    latest.current = data
    latestSlot.current = slot
    api.current?.apply(data, slot)
  }, [data, slot])
  useEffect(() => {
    latestQ.current = quality
    api.current?.setQuality(quality)
  }, [quality])
  useEffect(() => {
    pick.current = onPick
  }, [onPick])
  useEffect(() => {
    api.current?.setOpen(open)
  }, [open])

  return <div ref={host} className="office3d" aria-label="Escritório em 3D: arrasta para rodar, roda do rato para zoom" />
}

