'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { TraderId, TradingSnapshot } from '@/lib/trading-activity-shared'
import { buildCustomHumanoid, disposeHumanoidMaterials, pose, type Rig } from '../office/3d/humanoid'
import { sampleAt, smoothPath } from '../office/3d/places'
import type { Vec } from '../office/layout-map'
import { requestElevatorRide } from '../elevator-bus'
import {
  TD_FLOOR,
  TD_ROOMS,
  TD_TRADER_IDS,
  TD_TRADERS,
  tradingPlaceFor,
  tradingRouteBetween,
  type TradingPlace,
  type TradingRoomId,
} from './3d/trading-layout'
import { buildTradingWorld } from './3d/trading-world'

export type TradingQuality = 'auto' | 'alta' | 'media' | 'baixa'
type Tier = 'alta' | 'media' | 'baixa'
type TierCfg = { dpr: number; shadows: boolean; avatarShadows: boolean; shadowSize: number; fps: number; normals: boolean; env: boolean; lamps: boolean; label: string }

const TIERS: Record<Tier, TierCfg> = {
  alta: { dpr: 2, shadows: true, avatarShadows: true, shadowSize: 2048, fps: 60, normals: true, env: true, lamps: true, label: 'alta' },
  media: { dpr: 1.25, shadows: true, avatarShadows: false, shadowSize: 1024, fps: 60, normals: true, env: true, lamps: false, label: 'média' },
  baixa: { dpr: 1, shadows: false, avatarShadows: false, shadowSize: 512, fps: 30, normals: false, env: false, lamps: false, label: 'baixa' },
}
const SLOW_MS: Record<Tier, number> = { alta: 12, media: 20, baixa: Infinity }
const SLOW_SAMPLES = 20

const FIT_POINTS = [
  ...[TD_FLOOR.minX - 0.4, TD_FLOOR.maxX + 0.4].flatMap((x) =>
    [TD_FLOOR.minZ - 0.4, TD_FLOOR.maxZ + 0.4].flatMap((z) => [-0.4, 1.15].map((y) => new THREE.Vector3(x, y, z))),
  ),
  new THREE.Vector3(TD_FLOOR.minX - 1.7, 2.95, -1.25),
  new THREE.Vector3(TD_FLOOR.minX - 1.7, 2.95, 1.25),
  new THREE.Vector3(TD_FLOOR.minX, 2.3, TD_FLOOR.minZ),
  new THREE.Vector3(TD_FLOOR.maxX, 2.3, TD_FLOOR.minZ),
]
const FIT_PAD = { x: 14, top: 38, bottom: 14 }
const PHONE = '(max-width: 760px)'
const WIDE_AZIMUTH = THREE.MathUtils.degToRad(29)
const MAX_PIXELS = 4e6

const WALK_SPEED = 1.25
const STRIDE = 1.35
const SIT_S = 0.85

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)
const angTo = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

type AvatarMode = 'seated' | 'rising' | 'walking' | 'turning' | 'sitting' | 'standing'

type TraderCtl = {
  id: TraderId
  rig: Rig
  tag: HTMLButtonElement
  place: TradingPlace | null
  pending: TradingPlace | null
  mode: AvatarMode
  t: number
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
  nextLook: number
}

type Props = {
  snapshot: TradingSnapshot
  quality?: TradingQuality
  selected: TraderId | null
  onSelect: (id: TraderId) => void
}

/**
 * Piso Trading 3D ligado à atividade real automática do Claude Auto trading (Bottrading):
 *  - Os 4 avatares (Maurício, Rafael, Inês, Tomás) movem-se entre gabinete, sala de reuniões pós-teste,
 *    cozinha e lounge de acordo com o seu estado real.
 *  - Os ecrãs de cada gabinete acendem ou ficam em espera consoante a atividade.
 *  - Cada crachá sobre a cabeça é clicável e mostra o que a pessoa está exatamente a fazer.
 *  - Elevador 3D clicável ao lado do escritório do Maurício para descer ao piso Etsy.
 */
export default function Trading3D({ snapshot, quality = 'auto', selected, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{
    apply: (s: TradingSnapshot, sel: TraderId | null) => void
    setQuality: (q: TradingQuality) => void
    setSelected: (sel: TraderId | null) => void
  } | null>(null)
  const latestSnap = useRef<TradingSnapshot>(snapshot)
  const latestQ = useRef<TradingQuality>(quality)
  const latestSel = useRef<TraderId | null>(selected)
  const selectCb = useRef(onSelect)

  useEffect(() => {
    selectCb.current = onSelect
  }, [onSelect])

  useEffect(() => {
    const el = host.current
    if (!el) return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    } catch {
      el.textContent = 'Vista 3D indisponível neste dispositivo — usa o painel ao vivo abaixo.'
      el.classList.add('td-3d-loading')
      return
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.1
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#090f1d')
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0)
    pmrem.dispose()
    scene.environment = envRT.texture
    scene.environmentIntensity = 0.44

    const VIEW = 19
    const CX = (TD_FLOOR.minX + TD_FLOOR.maxX) / 2
    const camera = new THREE.OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, 0.1, 200)
    camera.position.set(CX + 20, 22, 24)
    const phone = window.matchMedia(PHONE)
    if (!phone.matches) {
      const r = Math.hypot(20, 24)
      camera.position.set(CX + r * Math.sin(WIDE_AZIMUTH), 22, r * Math.cos(WIDE_AZIMUTH))
    }
    camera.lookAt(CX, 0, 0)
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

    let pageScrollAt = -Infinity
    const onWheel = (e: WheelEvent) => {
      if (!el.contains(e.target as Node)) {
        pageScrollAt = e.timeStamp
        return
      }
      if (e.ctrlKey || camera.zoom > 1.001) return
      const gliding = e.timeStamp - pageScrollAt < 250
      if (e.deltaY < 0 && el.getBoundingClientRect().top >= 0 && !gliding) return
      pageScrollAt = e.timeStamp
      e.stopPropagation()
    }
    window.addEventListener('wheel', onWheel, { capture: true, passive: true })

    const hemi = new THREE.HemisphereLight('#8cb4f5', '#1d2230', 0.72)
    scene.add(hemi)
    const key = new THREE.DirectionalLight('#d3e6ff', 1.85)
    key.position.set(CX - 13, 22, -4)
    key.target.position.set(CX, 0, 0)
    key.shadow.camera.left = -18
    key.shadow.camera.right = 18
    key.shadow.camera.top = 13
    key.shadow.camera.bottom = -13
    key.shadow.camera.near = 5
    key.shadow.camera.far = 62
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.025
    key.shadow.radius = 4
    scene.add(key, key.target)

    const lamps: THREE.PointLight[] = [
      new THREE.PointLight('#ffca7a', 3.4, 13, 1.5),
      new THREE.PointLight('#67e8f9', 2.4, 11, 1.6),
      new THREE.PointLight('#ffd08a', 2.6, 12, 1.6),
      new THREE.PointLight('#ffcf86', 2.8, 14, 1.6),
      new THREE.PointLight('#52c7e8', 2.2, 12, 1.6),
    ]
    const lampAt: [number, number, number][] = [
      [-9.2, 2.35, -4.8],
      [-12.8, 2.35, 0],
      [0.45, 2.25, 5.1],
      [8.7, 2.35, 4.7],
      [-9.4, 2.35, 4.9],
    ]
    lamps.forEach((l, i) => {
      l.position.set(...lampAt[i])
      scene.add(l)
    })

    const built = buildTradingWorld()
    scene.add(built.world)

    const overlay = document.createElement('div')
    overlay.className = 'td3d-overlay'
    el.appendChild(overlay)
    const hud = document.createElement('div')
    hud.className = 'td3d-hud'
    el.appendChild(hud)

    const roomLabels = (Object.keys(TD_ROOMS) as TradingRoomId[]).map((id) => {
      const r = TD_ROOMS[id]
      const div = document.createElement('div')
      div.className = 'td3d-room-label'
      div.innerHTML = '<b></b><span></span>'
      div.querySelector('b')!.textContent = r.label
      div.querySelector('span')!.textContent = r.sub
      overlay.appendChild(div)
      return { div, at: new THREE.Vector3((r.x0 + r.x1) / 2, 0.05, r.z1 - 0.65) }
    })

    // 4 controladores de avatar conduzidos pelo estado ao vivo
    const ctls = {} as Record<TraderId, TraderCtl>
    for (const id of TD_TRADER_IDS) {
      const spec = TD_TRADERS[id]
      const rig = buildCustomHumanoid(spec.profile)
      scene.add(rig.root)

      const tag = document.createElement('button')
      tag.type = 'button'
      tag.className = 'td3d-badge'
      tag.style.setProperty('--accent', spec.accent)
      tag.innerHTML = '<i></i><b></b><span></span>'
      tag.querySelector('b')!.textContent = spec.name
      tag.addEventListener('click', () => selectCb.current(id))
      overlay.appendChild(tag)

      ctls[id] = {
        id,
        rig,
        tag,
        place: null,
        pending: null,
        mode: 'seated',
        t: 0,
        pos: { ...spec.seat },
        heading: angTo(spec.seat, spec.face),
        sit: 1,
        phase: 0,
        stride: 0,
        speed: 0,
        path: null,
        dist: 0,
        typing: false,
        type: 0,
        lean: 0,
        look: 0,
        lookTarget: 0,
        nextLook: 1.8 + Math.random() * 2.5,
      }
    }

    // elevador 3D ao lado do escritório do Maurício
    let elevHovered = false
    let elevBtnHovered = false
    let elevActivated = false
    const rideToEtsy = () => {
      if (elevActivated) return
      elevActivated = true
      requestElevatorRide('trading')
      window.setTimeout(() => {
        elevActivated = false
      }, 1500)
    }
    const elevTip = document.createElement('button')
    elevTip.type = 'button'
    elevTip.className = 'td3d-elev-tip'
    elevTip.textContent = '▼ Descer ao Piso Etsy'
    elevTip.setAttribute('aria-label', 'Elevador ao lado do escritório do Maurício: descer ao piso Etsy')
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
      rideToEtsy()
    })
    overlay.appendChild(elevTip)

    const ray = new THREE.Raycaster()
    const hitTarget = (e: PointerEvent): 'elevator' | TraderId | null => {
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      if (ray.intersectObject(built.elevator.hitMesh).length > 0) return 'elevator'
      for (const id of TD_TRADER_IDS) {
        if (ray.intersectObjects(ctls[id].rig.meshes, false).length > 0) return id
      }
      return null
    }
    let down: { x: number; y: number; t: number } | null = null
    renderer.domElement.addEventListener('pointerdown', (e) => {
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null
    })
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 380) {
        const hit = hitTarget(e)
        if (hit === 'elevator') {
          rideToEtsy()
          wake()
        } else if (hit) {
          selectCb.current(hit)
        }
      }
      down = null
    })
    renderer.domElement.addEventListener('pointermove', (e) => {
      if (e.buttons) return
      const hit = hitTarget(e)
      renderer.domElement.style.cursor = hit ? 'pointer' : ''
      const over = hit === 'elevator'
      if (over !== elevHovered) {
        elevHovered = over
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

    /* ---------------- qualidade adaptativa ---------------- */
    let pref: TradingQuality = latestQ.current
    let tier: Tier = pref === 'auto' ? 'alta' : pref
    const slow: number[] = []
    const materials = new Set<THREE.MeshStandardMaterial>()
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const mm of [o.material].flat()) if (mm instanceof THREE.MeshStandardMaterial) materials.add(mm)
    })
    const lamCache = new Map<THREE.MeshStandardMaterial, THREE.MeshLambertMaterial>()
    const swaps = new Map<THREE.Mesh, { std: THREE.MeshStandardMaterial; lam: THREE.MeshLambertMaterial }>()
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return
      const m = o.material
      if (m.transparent || m.userData.board) return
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
      key.castShadow = q.shadows
      if (key.shadow.mapSize.x !== q.shadowSize) {
        key.shadow.mapSize.set(q.shadowSize, q.shadowSize)
        key.shadow.map?.dispose()
        key.shadow.map = null
      }
      for (const id of TD_TRADER_IDS) {
        ctls[id].rig.blob.visible = !q.avatarShadows
        for (const m of ctls[id].rig.meshes) m.castShadow = q.avatarShadows
      }
      for (const m of materials) {
        const n = (m.userData.normal ??= m.normalMap ?? null) as THREE.Texture | null
        const want = q.normals ? n : null
        if (m.normalMap !== want) {
          m.normalMap = want
          m.needsUpdate = true
        }
      }
      scene.environment = q.env ? envRT.texture : null
      for (const [mesh, pair] of swaps) mesh.material = q.env ? pair.std : pair.lam
      for (const l of lamps) l.visible = q.lamps
      hemi.intensity = q.lamps ? 0.72 : 1.02
      if (wasShadows !== q.shadows) scene.traverse((o) => o instanceof THREE.Mesh && ((o.material as THREE.Material).needsUpdate = true))
      renderer.shadowMap.needsUpdate = true
      hud.textContent = `Qualidade ${q.label}${pref === 'auto' ? ' (automática)' : ''}`
      slow.length = 0
      size()
    }

    /* ---------------- aplicar dados reais do Claude Auto trading ---------------- */
    let firstApply = true

    const startWalk = (c: TraderCtl, from: TradingPlace | null) => {
      const to = c.pending!
      c.path = smoothPath(tradingRouteBetween(c.pos, from, to))
      c.dist = 0
      c.mode = 'walking'
    }

    const retarget = (c: TraderCtl, target: TradingPlace) => {
      if (c.place && target.key === c.place.key && c.mode !== 'walking' && c.mode !== 'turning') {
        c.pending = null
        return
      }
      if (reduced) {
        c.place = target
        c.pending = null
        c.pos = { ...target.seat }
        c.heading = angTo(target.seat, target.face)
        c.mode = target.kind === 'standing' ? 'standing' : 'seated'
        c.sit = target.kind === 'standing' ? 0 : 1
        return
      }
      c.pending = target
      if (c.mode === 'seated') {
        c.mode = 'rising'
        c.t = 0
      } else if (c.mode === 'sitting') {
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

    const updateSelectedClasses = (sel: TraderId | null) => {
      for (const id of TD_TRADER_IDS) {
        const active = sel === id
        ctls[id].tag.classList.toggle('selected', active)
        ctls[id].tag.setAttribute('aria-pressed', active ? 'true' : 'false')
      }
    }

    const applySnapshot = (snap: TradingSnapshot, sel: TraderId | null) => {
      for (const id of TD_TRADER_IDS) {
        const tr = snap.traders[id]
        const c = ctls[id]
        const activeAtDesk = tr.location === 'gabinete' && (tr.state === 'a_trabalhar' || tr.state === 'a_rever')
        for (const sm of built.screens[id]) {
          sm.emissiveIntensity = activeAtDesk ? 1.18 : 0.22
        }
        c.typing = activeAtDesk
        c.tag.querySelector('span')!.textContent = tr.headline
        c.tag.setAttribute('aria-label', `${tr.name} (${tr.role}): ${tr.headline}. Clica para ver detalhe.`)
        c.tag.dataset.state = tr.state

        const target = tradingPlaceFor(id, tr.location)
        if (firstApply) {
          c.place = target
          c.pos = { ...target.seat }
          c.heading = angTo(target.seat, target.face)
          c.mode = target.kind === 'standing' ? 'standing' : 'seated'
          c.sit = target.kind === 'standing' ? 0 : 1
        } else if (target.key !== (c.pending ?? c.place)?.key) {
          retarget(c, target)
        }
      }
      updateSelectedClasses(sel)
      firstApply = false
      renderer.shadowMap.needsUpdate = true
      wake()
    }

    /* ---------------- animação dos 4 avatares ---------------- */
    function stepAvatars(dt: number, tSec: number) {
      let anyMoving = false
      for (const id of TD_TRADER_IDS) {
        const c = ctls[id]
        c.t += dt
        switch (c.mode) {
          case 'rising': {
            c.sit = 1 - clamp01(c.t / SIT_S)
            if (c.place) {
              const k = ease(1 - c.sit)
              c.pos = { x: c.place.seat.x + (c.place.stand.x - c.place.seat.x) * k, z: c.place.seat.z + (c.place.stand.z - c.place.seat.z) * k }
            }
            c.type = Math.max(0, c.type - dt * 3)
            c.lean = Math.max(0, c.lean - dt * 2)
            anyMoving = true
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
            const want = Math.min(WALK_SPEED, Math.sqrt(2 * 1.2 * Math.max(0, left)) + 0.15)
            c.speed += Math.sign(want - c.speed) * Math.min(Math.abs(want - c.speed), 2.4 * dt)
            c.dist = Math.min(path.length, c.dist + c.speed * dt)
            const s = sampleAt(path, c.dist)
            const lookPt = sampleAt(path, Math.min(path.length, c.dist + 0.35))
            c.pos = s.pos
            if (Math.hypot(lookPt.pos.x - s.pos.x, lookPt.pos.z - s.pos.z) > 0.01) {
              const diff = wrap(angTo(s.pos, lookPt.pos) - c.heading)
              c.heading += Math.sign(diff) * Math.min(Math.abs(diff), 6 * dt)
            }
            c.phase += ((2 * Math.PI) / STRIDE) * c.speed * dt
            c.stride = Math.min(1, c.speed / WALK_SPEED)
            anyMoving = true
            if (c.dist >= path.length - 0.002) {
              c.place = c.pending
              c.pending = null
              c.mode = 'turning'
              c.t = 0
            }
            break
          }
          case 'turning': {
            const want = angTo(c.place!.seat, c.place!.face)
            const diff = wrap(want - c.heading)
            c.heading += Math.sign(diff) * Math.min(Math.abs(diff), 3.4 * dt)
            c.phase += 5 * dt
            c.stride = Math.max(0.15 * Math.min(1, Math.abs(diff) * 2), c.stride - dt * 3)
            c.speed = 0
            anyMoving = true
            if (Math.abs(diff) < 0.04) {
              c.heading = want
              c.stride = 0
              c.t = 0
              c.mode = c.place!.kind === 'standing' ? 'standing' : 'sitting'
            }
            break
          }
          case 'sitting': {
            c.sit = clamp01(c.t / SIT_S)
            c.stride = Math.max(0, c.stride - dt * 3)
            const p = c.place!
            const k = ease(c.sit)
            c.pos = { x: p.stand.x + (p.seat.x - p.stand.x) * k, z: p.stand.z + (p.seat.z - p.stand.z) * k }
            anyMoving = true
            if (c.sit >= 1) {
              c.mode = 'seated'
              c.t = 0
            }
            break
          }
          case 'seated': {
            const p = c.place!
            const wantType = c.typing && p.kind === 'desk' ? (reduced ? 0.25 : 1) : 0
            const wantLean = p.kind === 'sofa' ? 1 : 0
            c.type += Math.sign(wantType - c.type) * Math.min(Math.abs(wantType - c.type), dt * 2.5)
            c.lean += Math.sign(wantLean - c.lean) * Math.min(Math.abs(wantLean - c.lean), dt * 1.8)
            break
          }
          case 'standing': {
            c.stride = Math.max(0, c.stride - dt * 3)
            c.type = Math.max(0, c.type - dt * 3)
            break
          }
        }

        if (!reduced && (c.mode === 'seated' || c.mode === 'standing')) {
          c.nextLook -= dt
          if (c.nextLook <= 0) {
            c.lookTarget = (Math.random() - 0.5) * 0.72
            c.nextLook = 2.4 + Math.random() * 3.4
          }
          const diff = c.lookTarget - c.look
          c.look += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.35)
        } else {
          c.look = 0
        }

        const hipY = c.place?.hipY ?? c.pending?.hipY ?? 0.55
        const offset = id === 'rafael' ? 1.1 : id === 'ines' ? 2.2 : id === 'tomas' ? 3.3 : 0
        pose(c.rig, {
          sit: c.sit,
          phase: c.phase,
          stride: c.stride,
          type: c.type,
          lean: c.lean,
          hipY,
          t: reduced ? 0 : tSec + offset,
          look: c.look,
        })
        c.rig.root.position.set(c.pos.x, 0, c.pos.z)
        c.rig.root.rotation.y = c.heading
      }
      return anyMoving
    }

    /* ---------------- projeção & layout ---------------- */
    const size = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[tier].dpr, Math.max(1, Math.sqrt(MAX_PIXELS / (w * h)))))
      renderer.setSize(w, h, false)
      if (phone.matches) {
        const aspect = w / h
        const k = 0.52
        camera.left = -VIEW * aspect * k
        camera.right = VIEW * aspect * k
        camera.top = VIEW * k
        camera.bottom = -VIEW * k
      } else {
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
      for (const l of roomLabels) {
        v.copy(l.at).project(camera)
        l.div.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
      }
      v.copy(built.elevator.anchorWorld).project(camera)
      const ex = ((v.x + 1) / 2) * w
      const ey = ((1 - v.y) / 2) * h
      elevTip.style.visibility = ex < -40 || ex > w + 40 ? 'hidden' : 'visible'
      elevTip.style.transform = `translate(-50%, -100%) translate(${Math.max(84, Math.min(w - 84, ex))}px, ${Math.max(34, ey)}px)`

      const placed: { x: number; y: number }[] = []
      const pts = TD_TRADER_IDS.map((id) => {
        ctls[id].rig.head.getWorldPosition(v)
        v.y += 0.45
        v.project(camera)
        return { id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
      }).sort((a, b) => b.y - a.y)
      for (const p of pts) {
        let y = p.y
        while (placed.some((o) => Math.abs(o.x - p.x) < 210 && Math.abs(o.y - y) < 28)) y -= 30
        placed.push({ x: p.x, y })
        const clampedX = Math.max(105, Math.min(w - 105, p.x))
        ctls[p.id].tag.style.transform = `translate(-50%, -100%) translate(${clampedX}px, ${Math.max(32, y)}px)`
      }
    }

    let raf = 0
    let last = 0
    let clock = performance.now()
    let controlsMoving = false
    let sleeping = true
    controls.addEventListener('start', () => {
      controlsMoving = true
      wake()
    })
    controls.addEventListener('end', () => {
      controlsMoving = false
    })
    controls.addEventListener('change', () => wake())

    function wake() {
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
      const cap = reduced ? (controlsMoving ? TIERS[tier].fps : 30) : TIERS[tier].fps
      if (now - last < 1000 / cap - 1) {
        raf = requestAnimationFrame(loop)
        return
      }
      const interval = now - last
      const dt = Math.min(0.25, (now - clock) / 1000)
      clock = now
      last = now

      const moving = stepAvatars(dt, now / 1000)
      const elevMoving = built.elevator.update(dt, elevHovered || elevBtnHovered, elevActivated)
      const cam = controls.update() || controlsMoving
      if ((moving || elevMoving || !reduced) && TIERS[tier].avatarShadows) renderer.shadowMap.needsUpdate = true
      const t0 = performance.now()
      renderer.render(scene, camera)
      const cpu = performance.now() - t0
      placeOverlay()

      if (pref === 'auto' && !reduced && interval < 2000) {
        slow.push(Math.max(interval, cpu) - 1000 / cap)
        if (slow.length >= SLOW_SAMPLES) {
          const sorted = [...slow].sort((a, b) => a - b)
          const med = sorted[Math.floor(sorted.length / 2)]
          slow.length = 0
          if (med > SLOW_MS[tier]) setTier(tier === 'alta' ? 'media' : 'baixa')
        }
      }

      if (!reduced || moving || elevMoving || cam) raf = requestAnimationFrame(loop)
      else sleeping = true
    }

    const ro = new ResizeObserver(size)
    ro.observe(el)
    const onVis = () => document.visibilityState === 'visible' && wake()
    document.addEventListener('visibilitychange', onVis)

    setTier(tier)
    applySnapshot(latestSnap.current, latestSel.current)
    stepAvatars(0, 0)
    renderer.shadowMap.needsUpdate = true
    renderer.render(scene, camera)
    placeOverlay()
    wake()

    api.current = {
      apply: applySnapshot,
      setQuality: (q) => {
        pref = q
        setTier(q === 'auto' ? 'alta' : q)
      },
      setSelected: updateSelectedClasses,
    }

    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      controls.dispose()
      for (const id of TD_TRADER_IDS) {
        for (const m of ctls[id].rig.meshes) m.geometry.dispose()
        ctls[id].rig.blob.geometry.dispose()
        ;(ctls[id].rig.blob.material as THREE.Material).dispose()
      }
      disposeHumanoidMaterials()
      built.dispose()
      for (const l of lamCache.values()) l.dispose()
      envRT.dispose()
      key.shadow.map?.dispose()
      renderer.dispose()
      el.replaceChildren()
      api.current = null
    }
  }, [])

  useEffect(() => {
    latestSnap.current = snapshot
    api.current?.apply(snapshot, latestSel.current)
  }, [snapshot])

  useEffect(() => {
    latestSel.current = selected
    api.current?.setSelected(selected)
  }, [selected])

  useEffect(() => {
    latestQ.current = quality
    api.current?.setQuality(quality)
  }, [quality])

  return (
    <div
      ref={host}
      className="td-3d"
      role="region"
      aria-label="Piso de trading em 3D ligado ao Claude Auto trading: Maurício, Rafael, Inês e Tomás com atividade automática e elevador clicável"
    />
  )
}
