'use client'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/** Piso Trading 3D isométrico dark, no mesmo espírito do Office Etsy. */
export default function Trading3D() {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(0x070b14, 40, 90)
    const cam = new THREE.OrthographicCamera(-16, 16, 10, -10, 0.1, 120)
    cam.position.set(20, 20, 20); cam.lookAt(0, 0, 0)
    scene.add(new THREE.AmbientLight(0x8fb8ff, 1.15))
    const sun = new THREE.DirectionalLight(0xbfe3ff, 1.6); sun.position.set(12, 22, 6); scene.add(sun)
    const neon = new THREE.PointLight(0x22d3ee, 60, 34); neon.position.set(0, 7, 0); scene.add(neon)

    const mat = (c: number, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: .75, emissive: c, emissiveIntensity: e })
    const box = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, e = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, e)); m.position.set(x, y, z); scene.add(m); return m
    }
    const label = (text: string, x: number, y: number, z: number, color = '#e6edf7') => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96
      const g = cv.getContext('2d')!; g.font = '800 44px system-ui'; g.textAlign = 'center'
      g.fillStyle = 'rgba(4,10,22,.72)'; g.beginPath(); g.roundRect(56, 14, 400, 68, 34); g.fill()
      g.fillStyle = color; g.fillText(text, 256, 62)
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }))
      s.scale.set(4.6, .86, 1); s.position.set(x, y, z); scene.add(s)
    }
    // chão + grelha néon
    box(27, .5, 18, 0x0b1426, 0, -.25, 0)
    const grid = new THREE.GridHelper(26, 26, 0x164e63, 0x13233f); grid.position.y = .02; grid.scale.z = 17 / 26; scene.add(grid)
    // paredes baixas das salas
    const wall = (w: number, d: number, x: number, z: number, c = 0x1e3a5f) => box(w, 1.5, d, c, x, .75, z, .08)
    const room = (x: number, z: number, w: number, d: number, floor: number) => {
      box(w, .12, d, floor, x, .06, z)
      wall(w, .18, x, z - d / 2); wall(.18, d, x - w / 2, z)
    }
    const desk = (x: number, z: number, color: number, screens = 3, big = false) => {
      box(big ? 4.6 : 3.2, .18, 1.5, 0x27364f, x, 1, z)
      box(.18, 1, 1.2, 0x16233c, x - (big ? 2 : 1.35), .5, z); box(.18, 1, 1.2, 0x16233c, x + (big ? 2 : 1.35), .5, z)
      for (let i = 0; i < screens; i++) {
        const sx = x + (i - (screens - 1) / 2) * (big ? 1.05 : .95)
        const scr = box(.88, .62, .07, 0x04121f, sx, 1.62, z - .42, .25)
        scr.rotation.x = -.08
        box(.74, .05, .02, color, sx, 1.58 + (i % 2) * .14, z - .37, 1.4).rotation.z = i % 2 ? -.35 : .3
      }
      const chair = new THREE.Mesh(new THREE.CylinderGeometry(.42, .5, .85, 18), mat(color, .18))
      chair.position.set(x, .55, z + 1.15); scene.add(chair)
    }
    const people: { g: THREE.Group; x: number; z: number; r: number; s: number; p: number }[] = []
    const person = (name: string, color: number, x: number, z: number, r = .8) => {
      const g = new THREE.Group()
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(.34, .62, 6, 14), mat(color, .22)); body.position.y = 1; g.add(body)
      const head = new THREE.Mesh(new THREE.SphereGeometry(.31, 20, 16), mat(0xf2c49b)); head.position.y = 1.78; g.add(head)
      g.position.set(x, 0, z); scene.add(g)
      label(name, x, 2.75, z, `#${color.toString(16).padStart(6, '0')}`)
      people.push({ g, x, z, r, s: .35 + Math.random() * .3, p: Math.random() * 6 })
    }
    // Maurício (maior) + 3 traders
    room(-8.6, -4.4, 8.6, 7.6, 0x1a1a12); desk(-8.6, -5.4, 0xfbbf24, 5, true); person('Maurício', 0xfbbf24, -8.6, -2.6, 1.4)
    label('Coordenador', -8.6, 3.55, -2.6, '#fbbf24')
    const traders: [string, number, number][] = [['Rafael', 0x22d3ee, -1.2], ['Inês', 0xf472b6, 4.2], ['Tomás', 0xa3e635, 9.6]]
    for (const [n, c, x] of traders) { room(x, -4.4, 5, 7.6, 0x0d1830); desk(x, -5.4, c, 3); person(n, c, x, -2.8, .9) }
    // descanso / cozinha / reuniões
    room(-8.6, 4.6, 8.6, 6.4, 0x14213d)
    box(3.6, .8, 1.5, 0x334155, -10, .45, 5.6); box(2.6, 1.5, .15, 0x04121f, -10, 1.5, 3.1, .4)
    box(2.4, .15, 1.2, 0x14532d, -6.2, .85, 5.4, .25); label('Descanso 🎮', -8.6, 2.6, 4.6)
    room(-1.2, 4.6, 5, 6.4, 0x101c33)
    box(4.2, 1.1, 1.1, 0x27364f, -1.2, .55, 3.4); box(.9, 1.9, .9, 0x94a3b8, -2.9, .95, 6.4, .1)
    label('Cozinha ☕', -1.2, 2.6, 4.6)
    room(6.9, 4.6, 10.6, 6.4, 0x0d1830)
    const table = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, .22, 36), mat(0x1e3a5f, .15)); table.position.set(6.9, .95, 4.8); scene.add(table)
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const ch = new THREE.Mesh(new THREE.CylinderGeometry(.38, .44, .8, 14), mat(0x22d3ee, .2)); ch.position.set(6.9 + Math.cos(a) * 2.9, .45, 4.8 + Math.sin(a) * 2.2); scene.add(ch) }
    label('Reuniões pós-teste', 6.9, 2.7, 4.8, '#67e8f9')
    // elevador luminoso no canto
    box(2.2, 5.4, 2.2, 0x0a1a2e, 12.2, 2.7, -7.2, .15)
    box(.85, 3.4, .1, 0x155e75, 11.75, 1.9, -6.05, .8); box(.85, 3.4, .1, 0x155e75, 12.65, 1.9, -6.05, .8)
    label('Elevador ▼ 1', 12.2, 6.1, -7.2, '#67e8f9')
    // ecrã de mercado na parede
    box(9, 2.2, .15, 0x020617, 3.4, 3.4, -8.6, .5)
    for (let i = 0; i < 9; i++) box(.55, .5 + (i % 4) * .35, .06, i % 3 ? 0x22c55e : 0xef4444, -.2 + i * .9, 3.1, -8.48, 1.2)
    label('NQ · ES', 3.4, 5, -8.6, '#a3e635')

    const resize = () => {
      const w = el.clientWidth || 900, h = Math.max(420, Math.min(640, w * .56))
      renderer.setSize(w, h)
      const a = w / h, view = w < 640 ? 19 : 15.5
      cam.left = -view * a / 1.45; cam.right = view * a / 1.45; cam.top = view / 1.45; cam.bottom = -view / 1.45
      cam.updateProjectionMatrix()
    }
    resize(); const ro = new ResizeObserver(resize); ro.observe(el)
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => {
      const s = (t - t0) / 1000
      if (!reduced && !document.hidden) {
        for (const p of people) {
          p.g.position.x = p.x + Math.sin(s * p.s + p.p) * p.r
          p.g.position.z = p.z + Math.cos(s * p.s * .8 + p.p) * p.r * .45
          p.g.position.y = Math.abs(Math.sin(s * 3 + p.p)) * .07
          p.g.rotation.y = Math.cos(s * p.s + p.p) > 0 ? .7 : -.7
        }
        neon.intensity = 52 + Math.sin(s * 2) * 10
      }
      renderer.render(scene, cam); raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); el.replaceChildren() }
  }, [])
  return <div ref={host} className="td-3d" role="img" aria-label="Piso de trading 3D: Maurício, Rafael, Inês, Tomás, descanso, cozinha, reuniões e elevador" />
}
