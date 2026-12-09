import './style.css'
import {
  ACESFilmicToneMapping,
  MathUtils,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  WebGLRenderer,
} from 'three'
import { Compositor } from './compositor'
import { exhibits, introduction } from './copy'
import { Lettering } from './lettering'
import { cameraAt, clamp, ease, range, stations } from './route'
import { makeWorld } from './world'
import { preparePool } from './pool'
import { idle } from './idle'

const canvas = document.querySelector<HTMLCanvasElement>('#gallery')!
const arrival = document.querySelector<HTMLPictureElement>('#arrival')!
const enter = document.querySelector<HTMLButtonElement>('#enter')!
const reader = document.querySelector<HTMLElement>('#reading')!
for (const [title, text] of [['', introduction], ...exhibits.map((x) => [x.name, x.text])]) {
  if (title) {
    const heading = document.createElement('h2')
    heading.textContent = title
    reader.append(heading)
  }
  const p = document.createElement('p')
  p.textContent = text
  reader.append(p)
}
const grab = document.createElement('div')
grab.setAttribute('aria-hidden', 'true')
grab.className = 'grab'
document.body.append(grab)

const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
renderer.autoClear = false
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = 1.03
const camera = new PerspectiveCamera(41, 1, 0.05, 230)
const view = new Compositor()
const text = new Lettering(enter, wake)
const world = makeWorld(renderer, camera, wake)
const aim = new Vector3(),
  eye = new Vector3(),
  center = new Vector3(),
  desired = new Vector3()
const baseRotation = new Quaternion(),
  spin = new Quaternion(),
  delta = new Quaternion()
const identity = new Quaternion(),
  axis = new Vector3(0, 1, 0)
const offsets = stations.map(() => new Quaternion())
const media = window.matchMedia('(prefers-reduced-motion: reduce)')
let w = 0,
  h = 0,
  requestedResize = true,
  maxScroll = 1
let p = 0,
  target = 0,
  frame = 0,
  lastTime = 0
let active = -1,
  cacheStation = -1,
  cacheRevision = -1,
  cacheShadow = false
let museumReady = false
world.architecture
  .then(async () => {
    preparePool(renderer, world.scene, camera)
    museumReady = true
    wake()
    await idle()
    renderer.initRenderTarget(view.target)
    renderer.setRenderTarget(view.target)
    const compiled = renderer.compileAsync(world.scene, camera)
    renderer.setRenderTarget(null)
    await compiled
    await idle()
    await view.warm(renderer)
  })
  .catch((e) => console.error('Museum load failed', e))

function wake() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
}
function resize() {
  w = canvas.clientWidth
  h = canvas.clientHeight
  maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
  target = clamp(scrollY / maxScroll)
  const dpr = Math.min(window.devicePixelRatio, 1.5)
  renderer.setPixelRatio(dpr)
  renderer.setSize(w, h, false)
  view.resize(w, h, dpr)
  text.resize(w, h, dpr)
  camera.aspect = w / h
  camera.fov = w / h < 0.95 ? 53 : 40
  camera.updateProjectionMatrix()
  cacheStation = -1
  requestedResize = false
}

let pointer = -1
const lastBall = new Vector3(),
  newBall = new Vector3()
let ballX = 0,
  ballY = 0,
  ballRadius = 1
function ball(out: Vector3, x: number, y: number) {
  const u = (x - ballX) / ballRadius,
    v = (ballY - y) / ballRadius,
    n = u * u + v * v
  return out.set(u, v, n <= 0.5 ? Math.sqrt(1 - n) : 0.5 / Math.sqrt(n)).normalize()
}
grab.addEventListener('pointerdown', (e) => {
  if (active < 0 || pointer !== -1 || e.button !== 0) return
  pointer = e.pointerId
  grab.setPointerCapture(pointer)
  grab.classList.add('turning')
  ball(lastBall, e.clientX, e.clientY)
})
grab.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer || active < 0) return
  ball(newBall, e.clientX, e.clientY)
  delta.setFromUnitVectors(lastBall, newBall)
  offsets[active].premultiply(delta).normalize()
  lastBall.copy(newBall)
  wake()
})
function release() {
  if (pointer !== -1 && grab.hasPointerCapture(pointer)) grab.releasePointerCapture(pointer)
  pointer = -1
  grab.classList.remove('turning')
}
grab.addEventListener('lostpointercapture', release)
grab.addEventListener('pointerup', release)
grab.addEventListener('pointercancel', release)

function draw(time: number) {
  frame = 0
  if (document.hidden) return
  if (requestedResize) resize()
  const dt = Math.min(0.055, Math.max(1 / 240, (time - lastTime) / 1000))
  lastTime = time
  p = media.matches ? target : MathUtils.lerp(p, target, 1 - Math.exp(-dt * 19))
  if (Math.abs(p - target) < 0.000012) p = target
  if (museumReady || p > 0.16) world.request(0)
  if (Math.max(p, target) > 0.27) world.request(1)
  if (Math.max(p, target) > 0.55) world.request(2)
  cameraAt(p, eye, aim)
  if (w / h < 0.95 && p < 0.24) {
    const atDoor = ease(range(p, 0.035, 0.075)) * (1 - ease(range(p, 0.18, 0.24)))
    eye.z += 4 * atDoor
    aim.x += 3.65 * atDoor
    aim.y += 1.35 * atDoor
  }
  if (w / h < 0.95 && p < 0.075) {
    // On a portrait screen widen the view of both the western pool and the door.
    const opening = 1 - ease(p / 0.075)
    eye.z += opening * 8
    aim.x -= opening * 1.5
  }
  camera.position.copy(eye)
  camera.lookAt(aim)
  camera.updateMatrixWorld()
  const index = stations.findIndex((s) => p > s.start && p < s.end)
  const station = stations[index]
  const local = station ? range(p, station.start, station.end) : 0
  const blend =
    station && world.assets[index].loaded
      ? ease(local / 0.155) * (1 - ease((local - 0.835) / 0.165))
      : 0
  const q = range(local, 0.155, 0.835)
  let chapter = -1,
    reveal = 0,
    dust = 0,
    wash = 0
  if (p < 0.063) {
    chapter = 0
    reveal = 1
    dust = ease(range(p, 0.003, 0.059))
    wash = 0.93 * (1 - dust)
  } else if (p < 0.18) {
    chapter = 1
    reveal = ease(range(p, 0.069, 0.099))
    dust = ease(range(p, 0.139, 0.176))
    wash = 0.94 * reveal * (1 - dust)
  } else if (station && blend > 0.999 && q > 0 && q < 1) {
    chapter = index + 2
    reveal = ease(range(q, 0, 1 / 3))
    dust = ease(range(q, 0.5, 11 / 12))
  }

  if (active !== index || blend === 0) {
    if (active !== -1) {
      const old = world.assets[active]
      world.scene.add(old.pivot)
      old.pivot.position.copy(old.home)
      old.pivot.scale.setScalar(1)
      old.pivot.quaternion.identity()
      world.supports[active].shadow.visible = true
      release()
    }
    active = blend > 0 ? index : -1
    cacheStation = -1
  }
  if (blend > 0) {
    active = index
    const a = world.assets[index],
      narrow = w / h < 0.95 || w < 700
    if (a.pivot.parent !== world.front) world.front.add(a.pivot)
    world.supports[index].shadow.visible = blend < 0.08
    const fov = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const viewingDepth = 1.95
    const frustumH = 2 * fov * viewingDepth
    const fitHeight = narrow ? (index === 0 ? 0.43 : 0.57) : index === 0 ? 0.72 : 0.83
    const fitWidth = narrow ? 0.79 : 0.49
    const width = index === 0 ? Math.hypot(a.size.x, a.size.z) : a.size.x
    const scale = Math.min(
      (frustumH * fitHeight) / a.size.y,
      (frustumH * camera.aspect * fitWidth) / width,
    )
    const nx = narrow ? 0 : 0.36
    const projectedHeight = (scale * a.size.y) / frustumH
    const ny = narrow
      ? Math.min(-0.2, projectedHeight - 0.69)
      : index === 0
        ? projectedHeight - 0.79
        : -0.055
    desired.set(nx * viewingDepth * fov * camera.aspect, ny * viewingDepth * fov, -viewingDepth)
    camera.localToWorld(desired)
    a.pivot.position.lerpVectors(a.home, desired, blend)
    a.pivot.scale.setScalar(MathUtils.lerp(1, scale, blend))
    spin.setFromAxisAngle(axis, Math.PI * 2 * q)
    baseRotation.copy(camera.quaternion).multiply(offsets[index]).multiply(spin)
    a.pivot.quaternion.slerpQuaternions(identity, baseRotation, blend)
    if (
      cacheStation !== index ||
      cacheRevision !== world.revision ||
      cacheShadow !== world.supports[index].shadow.visible
    ) {
      renderer.setRenderTarget(view.target)
      renderer.clear()
      renderer.render(world.scene, camera)
      renderer.setRenderTarget(null)
      cacheStation = index
      cacheRevision = world.revision
      cacheShadow = world.supports[index].shadow.visible
    }
    renderer.clear()
    view.render(renderer, blend, 0, ease(range(q, 0, 0.12)) * (1 - ease(range(q, 0.75, 0.94))))
    renderer.clearDepth()
    renderer.render(world.front, camera)
    center.copy(a.pivot.position).project(camera)
    ballX = ((center.x + 1) * w) / 2
    ballY = ((1 - center.y) * h) / 2
    ballRadius = Math.max(65, Math.min(w * 0.39, h * 0.34))
    if (blend > 0.45) {
      const bw = Math.min(w * 0.9, Math.max(120, ((scale * a.size.x) / frustumH) * h + 45))
      const bh = Math.min(h * 0.86, Math.max(110, ((scale * a.size.y) / frustumH) * h + 38))
      Object.assign(grab.style, {
        display: 'block',
        left: ballX - bw * 0.5 + 'px',
        top: ballY - bh * 0.5 + 'px',
        width: bw + 'px',
        height: bh + 'px',
      })
    } else grab.style.display = 'none'
  } else {
    grab.style.display = 'none'
    renderer.clear()
    if (museumReady) renderer.render(world.scene, camera)
    view.render(renderer, 0, wash, chapter === 1 ? 1 : 0)
  }
  text.render(renderer, chapter, reveal, dust)
  if (museumReady && arrival.isConnected) arrival.remove()
  if (p !== target) wake()
}

enter.addEventListener('click', () =>
  window.scrollTo({ top: 0.12 * maxScroll, behavior: media.matches ? 'instant' : 'smooth' }),
)
window.addEventListener(
  'scroll',
  () => {
    target = clamp(scrollY / maxScroll)
    wake()
  },
  { passive: true },
)
window.addEventListener('resize', () => {
  requestedResize = true
  wake()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frame)
    frame = 0
    lastTime = 0
  } else wake()
})
media.addEventListener('change', wake)
resize()
p = target
wake()
