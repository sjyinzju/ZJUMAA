import {
  ACESFilmicToneMapping,
  MathUtils,
  Euler,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  WebGLRenderer,
} from 'three'
import { Compositor } from './compositor'
import { exhibits } from './copy'
import { PageDissolve } from './dissolve'
import { Lettering } from './lettering'
import { cameraAt, clamp, ease, entranceMenuStop, entranceTime, entryButtonStop, exhibitStop, hallStart, quizEntrance, range, routeScreens, stackedView, stations } from './route'
import { makeWorld } from './world'
import { preparePool } from './pool'
import { idle } from './idle'
import { connectQuiz } from './quiz'
import { tourNavigation } from './navigation'

export function startExhibition(root: HTMLElement, hero: HTMLElement, entranceMenu: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('#gallery')!
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  root.style.setProperty('--route-screens', String(routeScreens))
  const arrival = root.querySelector<HTMLPictureElement>('#arrival')!
  const arrivalImage = arrival.querySelector('img')!
  const enter = root.querySelector<HTMLButtonElement>('#enter')!
  const enterQuiz = root.querySelector<HTMLButtonElement>('#enter-quiz')!
  connectQuiz(enterQuiz)
  const reader = root.querySelector<HTMLElement>('#reading')!
  for (const { name, text } of exhibits) {
    const heading = document.createElement('h2')
    heading.textContent = name
    const p = document.createElement('p')
    p.textContent = text
    reader.append(heading, p)
  }
  const grab = document.createElement('div')
  grab.setAttribute('aria-hidden', 'true')
  grab.className = 'grab'
  root.append(grab)

  renderer.autoClear = false
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.03
  const camera = new PerspectiveCamera(41, 1, 0.05, 230)
  const view = new Compositor()
  const text = new Lettering(renderer, [hero, entranceMenu], wake)
  const pageDissolve = new PageDissolve()
  const world = makeWorld(renderer, camera, wake)
  const aim = new Vector3(),
    eye = new Vector3(),
    center = new Vector3(),
    desired = new Vector3()
  const baseRotation = new Quaternion(),
    spin = new Quaternion(),
    delta = new Quaternion()
  const homeRotation = new Quaternion(),
    axis = new Vector3(0, 1, 0)
  const offsets = stations.map(() => new Quaternion())
  const tilt = stations.map(() => new Euler(0, 0, 0, 'YXZ'))
  let pointerX = 0, pointerY = 0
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
  let initialStation: typeof stations[number] | undefined
  let loadFailed = false
  let closeupsWarmed = false
  let lastPrefetch = ''
  let direction = 1
  let focusEntry = false
  let enlarged = false, magnification = 0
  function magnify() {
    if (active < 0 || stations[active].kind === 'painting') return
    enlarged = !enlarged
    wake()
  }
  const navigation = tourNavigation(root, (position) => {
    // Adjacent stops travel through the gallery. Skip intervening spins when
    // jumping several chapters, without loading each high-resolution object.
    if (Math.abs(stationAt(position) - stationAt(p)) <= 1) {
      scrollToStage(position)
      return
    }
    direction = Math.sign(position - p)
    scrollToStage(position,true)
    p = target = position
    if (!media.matches) canvas.animate([{ opacity:0.18 },{ opacity:1 }],{ duration:360, easing:'ease-out' })
    wake()
  }, magnify)
  grab.addEventListener('dblclick',magnify)
  let exit: { start?: number; resolve: () => void } | undefined
  let updatePool: ReturnType<typeof preparePool>
  world.architecture
    .then(() => {
      updatePool = preparePool(renderer, world.scene, camera)
      museumReady = true
      if (initialStation) p = target = exhibitStop(initialStation)
      wake()
    })
    .catch((error) => {
      console.error('Museum load failed', error)
      if (museumReady) return
      loadFailed = true
      enter.disabled = true
      const retry = document.createElement('button')
      retry.className = 'retry-load'
      retry.textContent = '重新载入展览'
      retry.onclick = () => location.reload()
      root.append(retry)
      wake()
    })

  function wake() {
    if (!frame && !document.hidden && !root.hidden) frame = requestAnimationFrame(draw)
  }

  function finishExit() {
    if (!exit) return
    exit.resolve()
    exit = undefined
  }

  function setOverlay(element: HTMLElement, opacity: number, rasterized = false) {
    const value = String(rasterized ? 0 : opacity)
    if (element.style.opacity !== value) element.style.opacity = value
    const inert = opacity < 0.25
    if (element.inert !== inert) element.inert = inert
  }
  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    target = clamp(scrollY / maxScroll)
    const dpr = Math.min(window.devicePixelRatio, 1.5)
    requestedResize = false
    if (width === w && height === h && dpr === renderer.getPixelRatio()) return
    w = width
    h = height
    renderer.setDrawingBufferSize(w, h, dpr)
    view.resize(w, h, dpr)
    text.resize(w, h, dpr)
    pageDissolve.resize(w, h, dpr)
    if (!media.matches) void idle().then(() => pageDissolve.warm(renderer))
    camera.aspect = w / h
    camera.fov = w / h < 0.95 ? 53 : 40
    camera.updateProjectionMatrix()
    cacheStation = -1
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
    pointerX = e.clientX
    pointerY = e.clientY
    ball(lastBall, e.clientX, e.clientY)
  })
  grab.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer || active < 0) return
    if (stations[active].kind === 'painting') {
      const angles = tilt[active]
      angles.y = MathUtils.clamp(angles.y + (e.clientX - pointerX) / ballRadius * 0.7, -0.32, 0.32)
      angles.x = MathUtils.clamp(angles.x + (e.clientY - pointerY) / ballRadius * 0.55, -0.16, 0.16)
      offsets[active].setFromEuler(angles)
      pointerX = e.clientX
      pointerY = e.clientY
    } else {
      ball(newBall, e.clientX, e.clientY)
      delta.setFromUnitVectors(lastBall, newBall)
      offsets[active].premultiply(delta).normalize()
      lastBall.copy(newBall)
    }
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
    if (document.hidden || root.hidden) {
      finishExit()
      return
    }
    if (exit?.start !== undefined) {
      exit.start ||= time
      const progress = (time - exit.start) / 760
      if (progress >= 1) finishExit()
      else {
        pageDissolve.render(renderer, progress)
        wake()
      }
      return
    }
    if (requestedResize) resize()
    const dt = Math.min(0.055, Math.max(1 / 240, (time - lastTime) / 1000))
    lastTime = time
    if (!exit) {
      p = !museumReady ? 0 : media.matches ? target : MathUtils.lerp(p, target, 1 - Math.exp(-dt * 19))
      if (Math.abs(p - target) < 0.000012) p = target
    }
    const next = stationAt(p)
    const destination = stationAt(target)
    const prefetch = `${next}/${destination}/${direction}`
    if (museumReady && !exit && target >= hallStart && prefetch !== lastPrefetch) {
      lastPrefetch = prefetch
      world.preload(next, destination, direction)
      if (!closeupsWarmed) {
        closeupsWarmed = true
        void idle().then(() => {
          renderer.setRenderTarget(view.target)
          void renderer.compileAsync(world.scene, camera)
          renderer.setRenderTarget(null)
        })
      }
    }
    cameraAt(p, eye, aim)
    const entry = entranceTime(p)
    if (w / h < 0.95 && entry < 0.24) {
      const atDoor = ease(range(entry, 0.035, 0.075)) * (1 - ease(range(entry, 0.18, 0.24)))
      eye.z += 4 * atDoor
      aim.x += 3.65 * atDoor
      aim.y += 1.35 * atDoor
    }
    if (w / h < 0.95 && entry < 0.075) {
      // On a portrait screen widen the view of both the western pool and the door.
      const opening = 1 - ease(entry / 0.075)
      eye.z += opening * 8
      aim.x -= opening * 1.5
    }
    camera.position.copy(eye)
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    const index = stations.findIndex((s) => p > s.start && p < s.end)
    const station = stations[index]
    const painting = station?.kind === 'painting'
    const local = station ? range(p, station.start, station.end) : 0
    const blend =
      station && museumReady
        ? ease(local / 0.155) * (1 - ease((local - 0.835) / 0.165))
        : 0
    const q = range(local, 0.155, 0.835)
    const openingDust = ease(range(entry, 0.003, 0.059))
    const menuDust = ease(range(entry, 0.143, 0.178))
    const openingOpacity = loadFailed ? 0 : 1 - openingDust
    const menuOpacity = loadFailed ? 1 : ease(range(entry, 0.065, 0.093)) * (1 - menuDust)

    if (active !== index || blend === 0) {
      if (active !== -1) {
        const old = world.assets[active]
        world.scene.add(old.pivot)
        old.pivot.position.copy(old.home)
        old.pivot.scale.setScalar(1)
        old.pivot.rotation.set(0, stations[active].yaw, 0)
        old.grains!.visible = false
        world.supports[active].shadow.visible = true
        enlarged = false
        magnification = 0
        release()
      }
      active = blend > 0 ? index : -1
      cacheStation = -1
    }
    const waterMoving = !blend && !media.matches && !!updatePool?.(time * 0.001)
    if (blend < 0.5) enlarged = false
    const level = Number(enlarged)
    magnification = media.matches || Math.abs(level - magnification) < 0.002
      ? level : MathUtils.lerp(magnification,level,1 - Math.exp(-dt * 12))
    const narrow = stackedView(w,h)
    const scanning = painting && narrow && q > 0.24 && q < 0.98
    navigation(museumReady && !scanning ? p : 0, next, !painting && blend > 0.85, enlarged)
    if (blend > 0) {
      active = index
      const a = world.assets[index]
      if (a.pivot.parent !== world.front) world.front.add(a.pivot)
      world.supports[index].shadow.visible = blend < 0.08
      const fov = Math.tan(MathUtils.degToRad(camera.fov / 2))
      const viewingDepth = 1.95
      const frustumH = 2 * fov * viewingDepth
      const wideObject = a.size.x > a.size.y * 1.45
      const fitHeight = narrow ? Math.min(painting ? 0.54 : wideObject ? 0.44 : 0.55, Math.max(0.36, 0.85 - 240 / h))
        : wideObject ? 0.73 : 0.83
      const fitWidth = narrow ? 0.82 : 0.51
      const width = painting ? a.size.x : Math.hypot(a.size.x, a.size.z)
      const whole = Math.min(frustumH * fitHeight / a.size.y, frustumH * camera.aspect * fitWidth / width)
      const zoom = painting ? ease(range(q, 0.22, 0.42)) * (1 - ease(range(q, 0.83, 1))) : 0
      const nx = narrow ? 0 : 0.36 * (1 - magnification)
      const closeWidth = Math.min(0.89, 0.95 - Math.abs(nx))
      const close = Math.min(frustumH * 2.55 / a.size.y, frustumH * camera.aspect * closeWidth / width)
      const scale = MathUtils.lerp(whole, Math.max(whole, close), zoom) * (station.focusScale ?? 1)
        * (1 + magnification * (wideObject && !narrow ? 0.55 : 0.32))
      const projectedHeight = scale * a.size.y / frustumH
      const restY = narrow ? Math.max(-0.35, Math.min(-0.2, whole * a.size.y / frustumH - 0.69))
        : wideObject ? -0.13 : -0.025
      // At magnification, move the top and bottom edges through the viewport in reading order.
      const scan = ease(range(q, 0.42, 0.83))
      const readingHeight = narrow ? Math.min(0.62, projectedHeight * 0.76) : 0.84
      const ny = (restY + 2 * (station.focusLift ?? 0)) * (1 - zoom) * (1 - magnification)
        + zoom * (scan * 2 - 1) * Math.max(0, projectedHeight - readingHeight)
      desired.set(nx * viewingDepth * fov * camera.aspect, ny * viewingDepth * fov, -viewingDepth)
      camera.localToWorld(desired)
      a.pivot.position.lerpVectors(a.home, desired, blend)
      a.pivot.scale.setScalar(MathUtils.lerp(1, scale, blend))
      const turn = q - Math.sin(q * 2 * Math.PI) * 0.065
      spin.setFromAxisAngle(axis, painting ? 0 : Math.PI * 2 * turn)
      world.focusLight(index,blend,turn)
      const grains = a.grains!
      grains.visible = !media.matches && blend < 1
      if (grains.visible) {
        grains.material.uniforms.phase.value = blend
        grains.material.uniforms.ratio.value = renderer.getPixelRatio()
      }
      baseRotation.copy(camera.quaternion).multiply(offsets[index]).multiply(spin)
      homeRotation.setFromAxisAngle(axis, station.yaw)
      a.pivot.quaternion.slerpQuaternions(homeRotation, baseRotation, blend)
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
      view.render(renderer, blend, 0, (1-magnification) * ease(range(q, 0, 0.12)) * (1 - ease(range(q, painting ? 0.23 : 0.75, painting ? 0.44 : 0.94))))
      renderer.clearDepth()
      renderer.render(world.front, camera)
      center.copy(a.pivot.position).project(camera)
      ballX = ((center.x + 1) * w) / 2
      ballY = ((1 - center.y) * h) / 2
      ballRadius = Math.max(65, Math.min(w * 0.39, h * 0.34))
      if (blend > 0.45) {
        const bw = Math.min(w * 0.9, Math.max(120, ((scale * a.size.x) / frustumH) * h + 45))
        const bh = Math.max(110, ((scale * a.size.y) / frustumH) * h + 38)
        const top = Math.max(0, ballY - bh / 2)
        const bottom = Math.min(h, ballY + bh / 2)
        Object.assign(grab.style, {
          display: 'block',
          left: ballX - bw * 0.5 + 'px',
          top: top + 'px',
          width: bw + 'px',
          height: Math.max(0, bottom - top) + 'px',
        })
      } else grab.style.display = 'none'
    } else {
      grab.style.display = 'none'
      renderer.clear()
      if (museumReady) renderer.render(world.scene, camera)
      view.render(renderer, 0, openingOpacity + menuOpacity, Number(menuOpacity > 0))
    }
    if (station && blend > 0.999 && q > 0 && q < 1) {
      const reveal = ease(range(q, 0, painting ? 0.12 : 1 / 3))
      const dust = ease(range(q, painting ? 0.22 : 0.5, painting ? 0.43 : 11 / 12))
      text.render(index, reveal, Math.max(dust,magnification))
    }
    const openingInk = openingDust > 0 && text.render(hero, 1, openingDust)
    const menuInk = menuDust > 0 && text.render(entranceMenu, 1, menuDust)
    setOverlay(hero, openingOpacity, openingInk)
    setOverlay(entranceMenu, menuOpacity, menuInk)
    if (focusEntry && menuOpacity > 0.98) {
      enter.focus({ preventScroll: true })
      focusEntry = false
    }
    const showQuiz = museumReady && p >= quizEntrance
    if (enterQuiz.hidden === showQuiz) enterQuiz.hidden = !showQuiz
    if (museumReady && arrival.isConnected) arrival.remove()
    if (exit) {
      if (!menuInk && menuOpacity > 0 && !text.render(entranceMenu, 1, 0, menuOpacity)) {
        finishExit()
        return
      }
      pageDissolve.capture(renderer, museumReady ? undefined : arrivalImage)
      root.classList.add('leaving')
      exit.start = 0
      wake()
      return
    }
    if ((museumReady && p !== target) || waterMoving || magnification !== level) wake()
  }

  function stationAt(progress: number) {
    const index = stations.findIndex(s => progress <= s.end)
    return index < 0 ? stations.length - 1 : index
  }

  function scrollToStage(progress: number, instant = false) {
    const scrollRange = Math.max(0, root.offsetHeight - window.innerHeight)
    window.scrollTo({ top: progress * scrollRange, behavior: instant || media.matches ? 'instant' : 'smooth' })
  }

  enter.addEventListener('click', () => scrollToStage(entryButtonStop))
  window.addEventListener(
    'scroll',
    () => {
      if (root.hidden) return
      const nextTarget = clamp(scrollY / maxScroll)
      if (nextTarget !== target) direction = Math.sign(nextTarget - target)
      target = nextTarget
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
      finishExit()
    } else wake()
  })
  media.addEventListener('change', wake)
  window.addEventListener('online', () => {
    lastPrefetch = ''
    wake()
  })
  wake()

  return {
    approach(keyboard: boolean) {
      focusEntry = keyboard
      scrollToStage(entranceMenuStop)
    },
    refreshMenu() {
      text.refresh(entranceMenu)
    },
    resume(atMenu = false, exhibit?: string | null) {
      if (root.hidden) return
      root.classList.remove('leaving')
      requestedResize = true
      focusEntry = false
      initialStation = stations.find(s => s.file === exhibit)
      p = target = initialStation ? exhibitStop(initialStation) : atMenu ? entranceMenuStop : 0
      scrollToStage(target, true)
      setOverlay(hero, Number(!loadFailed && (!atMenu || !museumReady)))
      setOverlay(entranceMenu, Number(loadFailed || (atMenu && museumReady)))
      text.preload(entranceMenu)
      wake()
    },
    dissolve() {
      if (media.matches || document.hidden || renderer.getContext().isContextLost()) return
      return new Promise<void>((resolve) => {
        exit = { resolve }
        wake()
      })
    },
  }
}
