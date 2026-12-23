import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { brushedMetal, darkStone } from './textures'

export type ElevatorTheme = 'etsy' | 'trading'

export type Elevator3DHandle = {
  group: THREE.Group
  /** Malha principal de colisão do raycaster (cobre todo o portal frontal). */
  hitMesh: THREE.Mesh
  /** Ponto no espaço do mundo acima da placa para posicionar tooltip/botão HTML. */
  anchorWorld: THREE.Vector3
  /** Ponto central da porta no espaço do mundo. */
  centerWorld: THREE.Vector3
  /** Atualiza animação das portas e brilho (devolve true enquanto está a animar). */
  update: (dt: number, hovered: boolean, activated: boolean) => boolean
  /** Limpa geometrias, materiais e texturas próprias. */
  dispose: () => void
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  r = 0,
) {
  const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

function makeSignTexture(theme: ElevatorTheme) {
  const cv = document.createElement('canvas')
  cv.width = 768
  cv.height = 144
  const c = cv.getContext('2d')!
  const isEtsy = theme === 'etsy'

  const grad = c.createLinearGradient(0, 0, 768, 144)
  if (isEtsy) {
    grad.addColorStop(0, '#1a1612')
    grad.addColorStop(0.5, '#241e18')
    grad.addColorStop(1, '#16120f')
  } else {
    grad.addColorStop(0, '#071122')
    grad.addColorStop(0.5, '#0d1d36')
    grad.addColorStop(1, '#060e1c')
  }
  c.fillStyle = grad
  c.fillRect(0, 0, 768, 144)

  // moldura interior fina em latão / ciano
  c.strokeStyle = isEtsy ? 'rgba(214, 174, 102, 0.72)' : 'rgba(56, 211, 238, 0.65)'
  c.lineWidth = 4
  c.strokeRect(10, 10, 748, 124)

  // texto principal
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = isEtsy ? '#f3dfa8' : '#e6f7ff'
  c.font = '800 44px system-ui, -apple-system, sans-serif'
  c.fillText(isEtsy ? 'ELEVADOR · Trading ▲' : 'ELEVADOR · Piso Etsy ▼', 384, 58)

  c.fillStyle = isEtsy ? '#c7a463' : '#67e8f9'
  c.font = '600 24px system-ui, -apple-system, sans-serif'
  c.fillText(isEtsy ? 'CLICAR PARA SUBIR AO PISO 2' : 'CLICAR PARA DESCER AO PISO 1', 384, 104)

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function makeIndicatorTexture(theme: ElevatorTheme) {
  const cv = document.createElement('canvas')
  cv.width = 384
  cv.height = 112
  const c = cv.getContext('2d')!
  const isEtsy = theme === 'etsy'

  c.fillStyle = isEtsy ? '#110e0b' : '#030a16'
  c.fillRect(0, 0, 384, 112)

  // brilho sutil no centro
  const glow = c.createRadialGradient(192, 56, 6, 192, 56, 130)
  glow.addColorStop(0, isEtsy ? 'rgba(255, 206, 102, 0.24)' : 'rgba(34, 211, 238, 0.28)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  c.fillStyle = glow
  c.fillRect(0, 0, 384, 112)

  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = '800 58px ui-monospace, system-ui, sans-serif'

  if (isEtsy) {
    c.fillStyle = '#ffd56b'
    c.fillText('1', 96, 58)
    c.fillStyle = '#ffbe44'
    c.fillText('▲', 192, 56)
    c.fillStyle = 'rgba(232, 210, 168, 0.36)'
    c.fillText('2', 288, 58)
  } else {
    c.fillStyle = '#38e8ff'
    c.fillText('2', 96, 58)
    c.fillStyle = '#22d3ee'
    c.fillText('▼', 192, 58)
    c.fillStyle = 'rgba(165, 224, 240, 0.36)'
    c.fillText('1', 288, 58)
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Constrói o elevador arquitetónico em 3D (frente em x=0 virada para +X; caixa estende-se para -X).
 * - Materiais PBR coerentes com textures.ts (pedra escura, latão escovado, metal escovado, luz quente/ciano)
 * - Portas metálicas duplas animáveis no hover e no clique, revelando a cabina interior iluminada
 * - Indicador luminoso «1 ▲ 2» / «2 ▼ 1», botão de chamada luminoso, sanca de luz e placa legível
 */
export function buildElevator3D(opts: {
  theme: ElevatorTheme
  position: [number, number, number]
  rotationY?: number
}): Elevator3DHandle {
  const isEtsy = opts.theme === 'etsy'
  const group = new THREE.Group()
  group.position.set(...opts.position)
  group.rotation.y = opts.rotationY ?? 0

  const textures: THREE.Texture[] = []
  const materials: THREE.Material[] = []
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m)
    return m
  }

  const stoneTex = darkStone(isEtsy ? '#24262b' : '#141c2c', 256)
  const doorTex = brushedMetal(isEtsy ? '#8a7e6d' : '#3a4c63', 256)
  textures.push(stoneTex.map, stoneTex.normal, doorTex.map, doorTex.normal)

  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      normalMap: stoneTex.normal,
      roughness: 0.56,
      metalness: 0.14,
    }),
  )
  const darkMetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#181a1e' : '#0b1220',
      roughness: 0.32,
      metalness: 0.82,
    }),
  )
  const brass = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#cfa155' : '#c99b4f',
      roughness: 0.28,
      metalness: 0.84,
    }),
  )
  const doorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: doorTex.map,
      normalMap: doorTex.normal,
      roughness: 0.28,
      metalness: 0.82,
    }),
  )
  const cabWall = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#4d3524' : '#162238',
      roughness: 0.58,
      metalness: 0.08,
    }),
  )
  const cabSlat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#694932' : '#243652',
      roughness: 0.5,
      metalness: 0.1,
    }),
  )
  const cabMirror = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#cfd8e3',
      roughness: 0.08,
      metalness: 0.94,
    }),
  )
  const accentStrip = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#ffe0a3' : '#67e8f9',
      emissive: isEtsy ? '#ffae42' : '#22d3ee',
      emissiveIntensity: isEtsy ? 1.1 : 1.35,
      roughness: 0.25,
    }),
  )
  accentStrip.userData.board = true
  const cabLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#fff2d6' : '#d8f6ff',
      emissive: isEtsy ? '#ffc875' : '#38bdf8',
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
  )
  cabLightMat.userData.board = true
  const callBtnMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#ffe29c' : '#7ef3ff',
      emissive: isEtsy ? '#ffad33' : '#22d3ee',
      emissiveIntensity: 1.5,
      roughness: 0.22,
    }),
  )
  callBtnMat.userData.board = true
  const callRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isEtsy ? '#e8b959' : '#38bdf8',
      emissive: isEtsy ? '#d98a1c' : '#0ea5e9',
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.5,
    }),
  )
  callRingMat.userData.board = true
  const dimBtnMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2a2e36',
      roughness: 0.4,
      metalness: 0.6,
    }),
  )

  const W = 2.38 // largura total (Z)
  const H = 2.72 // altura total (Y)
  const D = 1.52 // profundidade da caixa (X: -D .. 0)
  const OPEN_W = 1.28
  const OPEN_H = 2.02
  const PIL_W = (W - OPEN_W) / 2 // 0.55 m cada pilar lateral

  // 1. Laje / patamar estrutural sob a caixa + soleira à entrada
  addBox(group, D + 0.16, 0.36, W + 0.2, darkMetal, -D / 2 - 0.04, -0.185, 0, 0.04)
  addBox(group, 0.82, 0.022, 1.96, stoneMat, 0.36, 0.011, 0, 0.006)
  // friso de latão no patamar de entrada
  addBox(group, 0.024, 0.025, 1.96, brass, 0.76, 0.012, 0)
  addBox(group, 0.12, 0.028, OPEN_W + 0.08, brass, 0.0, 0.014, 0)

  // 2. Caixa exterior do poço (costas, laterais, teto, coroamento)
  addBox(group, 0.14, H, W, stoneMat, -D + 0.07, H / 2, 0, 0.02) // fundo
  for (const s of [-1, 1]) {
    addBox(group, D, H, 0.14, stoneMat, -D / 2, H / 2, s * (W / 2 - 0.07), 0.02) // laterais
    // pilar frontal em pedra escura
    addBox(group, 0.18, H, PIL_W, stoneMat, -0.09, H / 2, s * (OPEN_W / 2 + PIL_W / 2), 0.015)
    // friso vertical em latão (e detalhe luminoso no Trading) junto ao vão
    addBox(group, 0.045, OPEN_H + 0.06, 0.045, brass, 0.005, (OPEN_H + 0.06) / 2, s * (OPEN_W / 2 + 0.022))
    if (!isEtsy) {
      addBox(group, 0.018, OPEN_H - 0.08, 0.018, accentStrip, 0.018, OPEN_H / 2 + 0.03, s * (OPEN_W / 2 + 0.056))
    }
    // rodapé em metal escuro
    addBox(group, 0.21, 0.11, PIL_W + 0.02, darkMetal, -0.09, 0.055, s * (OPEN_W / 2 + PIL_W / 2))
  }
  // travessa / bandeira superior sobre as portas
  const topH = H - OPEN_H
  addBox(group, 0.18, topH, OPEN_W + 0.06, stoneMat, -0.09, OPEN_H + topH / 2, 0, 0.015)
  // teto da caixa + cornija em latão
  addBox(group, D + 0.08, 0.08, W + 0.08, darkMetal, -D / 2 + 0.02, H + 0.04, 0, 0.015)
  addBox(group, D + 0.12, 0.035, W + 0.12, brass, -D / 2 + 0.03, H - 0.015, 0, 0.008)
  // moldura superior do vão das portas em latão
  addBox(group, 0.055, 0.045, OPEN_W + 0.09, brass, 0.005, OPEN_H + 0.022, 0)

  // 3. Cabina interior (visível quando as portas entreabrem)
  addBox(group, 0.06, OPEN_H, OPEN_W + 0.12, cabWall, -D + 0.2, OPEN_H / 2, 0)
  for (let i = 0; i < 9; i++) {
    const rz = -0.54 + (i * 1.08) / 8
    addBox(group, 0.03, OPEN_H - 0.12, 0.045, cabSlat, -D + 0.24, OPEN_H / 2, rz)
  }
  // espelho interior e corrimão em latão
  addBox(group, 0.016, 0.84, 0.78, cabMirror, -D + 0.26, 1.38, 0)
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.08, 12), brass)
  rail.rotation.x = Math.PI / 2
  rail.position.set(-D + 0.34, 0.92, 0)
  group.add(rail)
  // painel de luz no teto da cabina
  addBox(group, 0.92, 0.025, 1.04, cabLightMat, -D / 2 - 0.06, OPEN_H - 0.02, 0)
  // chão interior da cabina
  addBox(group, D - 0.2, 0.02, OPEN_W + 0.16, darkMetal, -D / 2 - 0.05, 0.02, 0)

  // 4. Portas metálicas escovadas duplas (animam ao longo de Z)
  const doorW = OPEN_W / 2 - 0.006
  const doorH = OPEN_H - 0.02
  const makeDoor = (side: -1 | 1) => {
    const dg = new THREE.Group()
    addBox(dg, 0.044, doorH, doorW, doorMat, 0, doorH / 2 + 0.02, 0, 0.006)
    // friso vertical em latão na aresta interior de encontro
    addBox(dg, 0.05, doorH - 0.06, 0.026, brass, 0.004, doorH / 2 + 0.02, -side * (doorW / 2 - 0.03))
    // friso horizontal subtil a meia altura
    addBox(dg, 0.048, 0.018, doorW - 0.06, darkMetal, 0.003, 0.98, 0)
    dg.position.set(-0.075, 0, side * (doorW / 2 + 0.004))
    group.add(dg)
    return dg
  }
  const leftDoor = makeDoor(-1)
  const rightDoor = makeDoor(1)
  const closedZ = doorW / 2 + 0.004

  // 5. Luz quente / ciano por cima do portal (sanca arquitetónica)
  addBox(group, 0.11, 0.042, OPEN_W + 0.14, brass, 0.045, OPEN_H + 0.085, 0, 0.008)
  addBox(group, 0.05, 0.016, OPEN_W + 0.04, accentStrip, 0.052, OPEN_H + 0.062, 0)

  // 6. Indicador de piso luminoso «1 ▲ 2» / «2 ▼ 1»
  const indTex = makeIndicatorTexture(opts.theme)
  textures.push(indTex)
  addBox(group, 0.04, 0.2, 0.62, darkMetal, 0.01, OPEN_H + 0.24, 0, 0.008)
  addBox(group, 0.046, 0.215, 0.635, brass, 0.004, OPEN_H + 0.24, 0, 0.008)
  const indMat = trackMat(
    new THREE.MeshBasicMaterial({ map: indTex, toneMapped: false }),
  )
  const indMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.17), indMat)
  indMesh.rotation.y = Math.PI / 2
  indMesh.position.set(0.032, OPEN_H + 0.24, 0)
  indMesh.userData.board = true
  group.add(indMesh)

  // 7. Placa arquitetónica superior «ELEVADOR · Trading ▲» / «ELEVADOR · Piso Etsy ▼»
  const signTex = makeSignTexture(opts.theme)
  textures.push(signTex)
  addBox(group, 0.045, 0.31, 1.62, brass, 0.01, OPEN_H + 0.52, 0, 0.01)
  const signMat = trackMat(
    new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }),
  )
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.27), signMat)
  signMesh.rotation.y = Math.PI / 2
  signMesh.position.set(0.035, OPEN_H + 0.52, 0)
  signMesh.userData.board = true
  group.add(signMesh)

  // 8. Botão de chamada luminoso no pilar direito (+Z)
  const panelZ = OPEN_W / 2 + PIL_W * 0.46
  addBox(group, 0.032, 0.32, 0.17, brass, 0.012, 1.08, panelZ, 0.008)
  addBox(group, 0.036, 0.28, 0.135, darkMetal, 0.016, 1.08, panelZ, 0.006)
  // botão ativo (em cima no Etsy, em baixo no Trading) + botão inativo
  const activeY = isEtsy ? 1.135 : 1.025
  const inactiveY = isEtsy ? 1.025 : 1.135
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.014, 18), callRingMat)
  halo.rotation.z = Math.PI / 2
  halo.position.set(0.034, activeY, panelZ)
  group.add(halo)
  const activeBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.022, 18), callBtnMat)
  activeBtn.rotation.z = Math.PI / 2
  activeBtn.position.set(0.038, activeY, panelZ)
  group.add(activeBtn)
  const inactiveBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 16), dimBtnMat)
  inactiveBtn.rotation.z = Math.PI / 2
  inactiveBtn.position.set(0.036, inactiveY, panelZ)
  group.add(inactiveBtn)

  // 9. Caixa invisível generosa para raycasting limpo (sem buracos entre portas e frisos)
  const hitMat = trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
  const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(D + 0.24, H + 0.1, W + 0.12), hitMat)
  hitMesh.position.set(-D / 2 + 0.08, H / 2, 0)
  hitMesh.userData.elevatorHit = true
  group.add(hitMesh)

  group.updateMatrixWorld(true)
  const anchorWorld = new THREE.Vector3(0.08, H + 0.24, 0).applyMatrix4(group.matrixWorld)
  const centerWorld = new THREE.Vector3(0.08, 1.35, 0).applyMatrix4(group.matrixWorld)

  let open = 0
  let glowBoost = 0

  const update = (dt: number, hovered: boolean, activated: boolean) => {
    const targetOpen = activated ? 0.92 : hovered ? 0.27 : 0
    const targetGlow = activated ? 1 : hovered ? 0.65 : 0
    const speed = activated ? 6.5 : 5.5
    const dOpen = targetOpen - open
    const dGlow = targetGlow - glowBoost
    const moving = Math.abs(dOpen) > 0.002 || Math.abs(dGlow) > 0.002

    open += dOpen * Math.min(1, dt * speed)
    glowBoost += dGlow * Math.min(1, dt * 7)
    if (!moving) {
      open = targetOpen
      glowBoost = targetGlow
    }

    const slide = open * 0.44
    leftDoor.position.z = -closedZ - slide
    rightDoor.position.z = closedZ + slide
    accentStrip.emissiveIntensity = (isEtsy ? 1.1 : 1.35) + glowBoost * 1.4
    callBtnMat.emissiveIntensity = 1.5 + glowBoost * 2.1
    callRingMat.emissiveIntensity = 0.75 + glowBoost * 1.6
    cabLightMat.emissiveIntensity = 1.2 + open * 1.3
    return moving
  }

  const dispose = () => {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose()
    })
    for (const m of materials) m.dispose()
    for (const t of textures) t.dispose()
  }

  return { group, hitMesh, anchorWorld, centerWorld, update, dispose }
}
