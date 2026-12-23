'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildCustomHumanoid, disposeHumanoidMaterials, pose, type Rig } from '../office/3d/humanoid'
import { sampleAt, smoothPath } from '../office/3d/places'
import type { Vec } from '../office/layout-map'
import { requestElevatorRide } from '../elevator-bus'
import { TD_FLOOR, TD_ROOMS, TD_TRADER_IDS, TD_TRADERS, TOMAS_PATROL, type TraderId, type TradingRoomId } from './3d/trading-layout'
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
const FIT_PAD = { x: 14, top: 34, bottom: 14 }
const PHONE = '(max-width: 760px)'
const WIDE_AZIMUTH = THREE.MathUtils.degToRad(29)
const MAX_PIXELS = 4e6

const WALK_SPEED = 1.18
const STRIDE = 1.35
const SIT_S = 0.9

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const angTo = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

type PatrolPhase = 'walking' | 'turning' | 'sitting' | 'paused' | 'rising'

/**
 * Piso Trading 3D com a mesma qualidade realista PBR do Office Etsy:
 *  - materiais PBR com texturas procedurais (textures.ts), RoomEnvironment, ACES tone mapping e sombras suaves
 *  - OrbitControls igual ao Office Etsy (sem prender o scroll da página)
 *  - 4 humanoides articulados (Maurício, Rafael, Inês a trabalhar nos ecrãs; Tomás a alternar entre backtests, cozinha e sala de reuniões pós-teste)
 *  - Elevador 3D clicável ao lado do escritório do Maurício com portas animadas no hover e transição suave para o piso Etsy.
 */
export default function Trading3D({ quality = 'auto' }: { quality?: TradingQuality }) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ setQuality: (q: TradingQuality) => void } | null>(null)
  const latestQ = useRef<TradingQuality>(quality)

  useEffect(() => {
    const el = host.current
    if (!el) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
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

    // roda do rato solta a página quando sem zoom (igual ao Office Etsy)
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

    // iluminação dark trader: azul-noite ambiente + chave fria suave + pontos quentes nos gabinetes/cozinha/reuniões e ciano discreto no corredor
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
      new THREE.PointLight('#ffca7a', 3.4, 13, 1.5), // Maurício (quente)
      new THREE.PointLight('#67e8f9', 2.4, 11, 1.6), // elevador / corredor ciano contido
      new THREE.PointLight('#ffd08a', 2.6, 12, 1.6), // cozinha pendentes
      new THREE.PointLight('#ffcf86', 2.8, 14, 1.6), // sala reuniões pós-teste
      new THREE.PointLight('#52c7e8', 2.2, 12, 1.6), // descanso & jogos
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

    // overlays HTML limpos (rótulos discretos das salas, crachás dos 4 traders e tooltip clicável do elevador)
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

    // 4 avatares articulados
    const rigs = {} as Record<TraderId, Rig>
    const tags = {} as Record<TraderId, HTMLDivElement>
    const looks: Record<TraderId, { cur: number; target: number; next: number }> = {
      mauricio: { cur: 0, target: 0, next: 2.2 },
      rafael: { cur: 0, target: 0, next: 1.5 },
      ines: { cur: 0, target: 0, next: 2.8 },
      tomas: { cur: 0, target: 0, next: 3.0 },
    }
    for (const id of TD_TRADER_IDS) {
      const spec = TD_TRADERS[id]
      const rig = buildCustomHumanoid(spec.profile)
      rig.root.position.set(spec.seat.x, 0, spec.seat.z)
      rig.root.rotation.y = angTo(spec.seat, spec.face)
      scene.add(rig.root)
      rigs[id] = rig

      const tag = document.createElement('div')
      tag.className = 'td3d-badge'
      tag.style.setProperty('--accent', spec.accent)
      tag.innerHTML = '<i></i><b></b><span></span>'
      tag.querySelector('b')!.textContent = spec.name
      tag.querySelector('span')!.textContent = spec.role
      overlay.appendChild(tag)
      tags[id] = tag
    }

    // patrulha realista do Tomás (começa a sair do gabinete em direção à sala de reuniões pós-teste, depois cozinha e volta a trabalhar)
    const tomasStart: Vec = { x: TD_TRADERS.tomas.stand.x, z: TD_TRADERS.tomas.stand.z }
    const tomasState = {
      stopIdx: 0,
      phase: 'walking' as PatrolPhase,
      pos: { ...tomasStart },
      heading: angTo(tomasStart, TOMAS_PATROL[0].way[0]),
      sit: 0,
      phaseWalk: 0,
      stride: 0,
      speed: 0,
      dist: 0,
      t: 0,
      path: smoothPath([tomasStart, ...TOMAS_PATROL[0].way]),
    }
    if (reduced) {
      // com prefers-reduced-motion: todos sentados calmamente nos seus escritórios
      tomasState.phase = 'paused'
      tomasState.stopIdx = TOMAS_PATROL.length - 1
      tomasState.pos = { ...TD_TRADERS.tomas.seat }
      tomasState.heading = angTo(TD_TRADERS.tomas.seat, TD_TRADERS.tomas.face)
      tomasState.sit = 1
    }

    // tooltip/botão HTML acessível sobre o elevador 3D (ao lado do escritório do Maurício)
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
    const hitElevator = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      return ray.intersectObject(built.elevator.hitMesh).length > 0
    }
    let down: { x: number; y: number; t: number } | null = null
    renderer.domElement.addEventListener('pointerdown', (e) => {
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null
    })
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 380 && hitElevator(e)) {
        rideToEtsy()
        wake()
      }
      down = null
    })
    renderer.domElement.addEventListener('pointermove', (e) => {
      if (e.buttons) return
      const over = hitElevator(e)
      renderer.domElement.style.cursor = over ? 'pointer' : ''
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

    /* ---------------- qualidade adaptativa (mesmo esquema do Office Etsy) ---------------- */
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
        rigs[id].blob.visible = !q.avatarShadows
        for (const m of rigs[id].meshes) m.castShadow = q.avatarShadows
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

    /* ---------------- animação dos 4 avatares ---------------- */
    function stepAvatars(dt: number, tSec: number) {
      // Maurício, Rafael e Inês: sentados a teclar com respiração e olhares naturais entre os vários ecrãs
      for (const id of ['mauricio', 'rafael', 'ines'] as const) {
        const lk = looks[id]
        if (!reduced) {
          lk.next -= dt
          if (lk.next <= 0) {
            lk.target = (Math.random() - 0.5) * 0.75
            lk.next = 2.4 + Math.random() * 3.2
          }
          const diff = lk.target - lk.cur
          lk.cur += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.4)
        }
        pose(rigs[id], {
          sit: 1,
          phase: 0,
          stride: 0,
          type: reduced ? 0.3 : 1,
          lean: 0,
          hipY: 0.55,
          t: reduced ? 0 : tSec + (id === 'rafael' ? 1.1 : id === 'ines' ? 2.3 : 0),
          look: lk.cur,
        })
      }

      // Tomás: passeia pelo corredor entre a sala de reuniões pós-teste, a cozinha e o seu escritório de backtesting
      if (!reduced) {
        const ts = tomasState
        const stop = TOMAS_PATROL[ts.stopIdx]
        ts.t += dt
        if (ts.phase === 'walking') {
          const left = ts.path.length - ts.dist
          const want = Math.min(WALK_SPEED, Math.sqrt(2 * 1.2 * Math.max(0, left)) + 0.15)
          ts.speed += Math.sign(want - ts.speed) * Math.min(Math.abs(want - ts.speed), 2.4 * dt)
          ts.dist = Math.min(ts.path.length, ts.dist + ts.speed * dt)
          const s = sampleAt(ts.path, ts.dist)
          const lookPt = sampleAt(ts.path, Math.min(ts.path.length, ts.dist + 0.35))
          ts.pos = s.pos
          if (Math.hypot(lookPt.pos.x - s.pos.x, lookPt.pos.z - s.pos.z) > 0.01) {
            const diff = wrap(angTo(s.pos, lookPt.pos) - ts.heading)
            ts.heading += Math.sign(diff) * Math.min(Math.abs(diff), 6 * dt)
          }
          ts.phaseWalk += ((2 * Math.PI) / STRIDE) * ts.speed * dt
          ts.stride = Math.min(1, ts.speed / WALK_SPEED)
          if (ts.dist >= ts.path.length - 0.002) {
            ts.phase = 'turning'
            ts.t = 0
          }
        } else if (ts.phase === 'turning') {
          const want = angTo(ts.pos, stop.face)
          const diff = wrap(want - ts.heading)
          ts.heading += Math.sign(diff) * Math.min(Math.abs(diff), 3.4 * dt)
          ts.phaseWalk += 5 * dt
          ts.stride = Math.max(0.15 * Math.min(1, Math.abs(diff) * 2), ts.stride - dt * 3)
          ts.speed = 0
          if (Math.abs(diff) < 0.04) {
            ts.heading = want
            ts.stride = 0
            ts.t = 0
            ts.phase = stop.seatAtDesk ? 'sitting' : 'paused'
          }
        } else if (ts.phase === 'sitting') {
          ts.sit = clamp01(ts.t / SIT_S)
          const stand = TD_TRADERS.tomas.stand
          const seat = TD_TRADERS.tomas.seat
          ts.pos = { x: stand.x + (seat.x - stand.x) * ts.sit, z: stand.z + (seat.z - stand.z) * ts.sit }
          if (ts.sit >= 1) {
            ts.phase = 'paused'
            ts.t = 0
          }
        } else if (ts.phase === 'paused') {
          ts.stride = Math.max(0, ts.stride - dt * 3)
          if (ts.t >= stop.pauseS) {
            ts.t = 0
            if (stop.seatAtDesk) ts.phase = 'rising'
            else {
              ts.stopIdx = (ts.stopIdx + 1) % TOMAS_PATROL.length
              ts.path = smoothPath([ts.pos, ...TOMAS_PATROL[ts.stopIdx].way])
              ts.dist = 0
              ts.phase = 'walking'
            }
          }
        } else if (ts.phase === 'rising') {
          ts.sit = 1 - clamp01(ts.t / SIT_S)
          const stand = TD_TRADERS.tomas.stand
          const seat = TD_TRADERS.tomas.seat
          ts.pos = { x: seat.x + (stand.x - seat.x) * (1 - ts.sit), z: seat.z + (stand.z - seat.z) * (1 - ts.sit) }
          if (ts.sit <= 0) {
            ts.stopIdx = (ts.stopIdx + 1) % TOMAS_PATROL.length
            ts.path = smoothPath([ts.pos, ...TOMAS_PATROL[ts.stopIdx].way])
            ts.dist = 0
            ts.phase = 'walking'
            ts.t = 0
          }
        }
      }

      const tomasTyping = tomasState.phase === 'paused' && tomasState.sit > 0.9 ? (reduced ? 0.3 : 1) : 0
      pose(rigs.tomas, {
        sit: tomasState.sit,
        phase: tomasState.phaseWalk,
        stride: tomasState.stride,
        type: tomasTyping,
        lean: 0,
        hipY: 0.55,
        t: reduced ? 0 : tSec + 3.4,
        look: tomasState.phase === 'paused' && !tomasTyping ? Math.sin(tSec * 0.9) * 0.35 : 0,
      })
      rigs.tomas.root.position.set(tomasState.pos.x, 0, tomasState.pos.z)
      rigs.tomas.root.rotation.y = tomasState.heading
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
        rigs[id].head.getWorldPosition(v)
        v.y += 0.44
        v.project(camera)
        return { id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
      }).sort((a, b) => b.y - a.y)
      for (const p of pts) {
        let y = p.y
        while (placed.some((o) => Math.abs(o.x - p.x) < 165 && Math.abs(o.y - y) < 26)) y -= 28
        placed.push({ x: p.x, y })
        tags[p.id].style.transform = `translate(-50%, -100%) translate(${p.x}px, ${y}px)`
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

      stepAvatars(dt, now / 1000)
      const elevMoving = built.elevator.update(dt, elevHovered || elevBtnHovered, elevActivated)
      const cam = controls.update() || controlsMoving
      if ((!reduced || elevMoving) && TIERS[tier].avatarShadows) renderer.shadowMap.needsUpdate = true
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

      if (!reduced || elevMoving || cam) raf = requestAnimationFrame(loop)
      else sleeping = true
    }

    const ro = new ResizeObserver(size)
    ro.observe(el)
    const onVis = () => document.visibilityState === 'visible' && wake()
    document.addEventListener('visibilitychange', onVis)

    setTier(tier)
    stepAvatars(0, 0)
    renderer.shadowMap.needsUpdate = true
    renderer.render(scene, camera)
    placeOverlay()
    wake()

    api.current = {
      setQuality: (q) => {
        pref = q
        setTier(q === 'auto' ? 'alta' : q)
      },
    }

    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      controls.dispose()
      for (const id of TD_TRADER_IDS) {
        for (const m of rigs[id].meshes) m.geometry.dispose()
        rigs[id].blob.geometry.dispose()
        ;(rigs[id].blob.material as THREE.Material).dispose()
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
    latestQ.current = quality
    api.current?.setQuality(quality)
  }, [quality])

  return (
    <div
      ref={host}
      className="td-3d"
      role="region"
      aria-label="Piso de trading em 3D realista: escritórios de Maurício, Rafael, Inês e Tomás, sala de descanso com jogos, cozinha, sala de reuniões pós-teste e elevador clicável"
    />
  )
}
