import {
  ACESFilmicToneMapping,
  MathUtils,
  Euler,
  PerspectiveCamera,
  Quaternion,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { Compositor } from './compositor'
import type { Hall } from './copy'
import { PageDissolve } from './dissolve'
import { Lettering } from './lettering'
import { branchStart, cameraAt, choiceEnd, clamp, ease, entranceMenuStop, entranceTime, entryButtonStop, exhibitStop, hallArrival, hallStart, stationAt, range, routeScreens, stackedView, stations } from './route'
import { makeWorld } from './world'
import { preparePool } from './pool'
import { idle } from './idle'
import { tourNavigation } from './navigation'

export function startExhibition(root: HTMLElement, hero: HTMLElement, entranceMenu: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('#gallery')!
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  root.style.setProperty('--route-screens', String(routeScreens))
  const arrival = root.querySelector<HTMLPictureElement>('#arrival')!
  const arrivalImage = arrival.querySelector('img')!
  const enter = root.querySelector<HTMLButtonElement>('#enter')!
  const reader = root.querySelector<HTMLElement>('#reading')!
  for (const { name, text } of stations) {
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
    pitch = new Quaternion(),
    horizontal = new Vector3(1,0,0),
    axis = new Vector3(0, 1, 0)
  const offsets = stations.map(() => new Quaternion())
  const tilt = stations.map(() => new Euler(0, 0, 0, 'YXZ'))
  let pointerX = 0, pointerY = 0
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  const twilight = document.createElement('div')
  twilight.className = 'twilight-switch'
  twilight.hidden = true
  twilight.setAttribute('role','group')
  twilight.setAttribute('aria-label','光照')
  root.append(twilight)
  let dusk = Number(new URLSearchParams(location.search).get('light') === 'dusk')
  let phase = dusk
  if (dusk) {
    root.classList.add('twilight')
    view.dusk.value = 1
  }
  const times = ['日景','暮色'].map((name,i) => {
    const option = document.createElement('button')
    option.type = 'button'
    option.textContent = name
    option.ariaPressed = String(dusk === i)
    option.onclick = () => {
      dusk = i
      times.forEach((item,j) => { item.ariaPressed = String(j === i) })
      const url = new URL(location.href)
      if (dusk) url.searchParams.set('light','dusk')
      else url.searchParams.delete('light')
      history.replaceState(history.state,'',url)
      wake()
    }
    twilight.append(option)
    return option
  })
  let travel: { from: number; to: number; start: number; duration: number } | undefined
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
  let hall: Hall = 1
  let loadFailed = false
  let closeupsWarmed = false
  let lastPrefetch = ''
  let direction = 1
  let focusEntry = false
  const cursor = new Vector2(), lamp = new Vector2()
  let enlarged = false, magnification = 0, zoomFactor = 1
  function magnify() {
    if (active < 0 || stations[active].kind === 'painting') return
    enlarged = !enlarged
    if (enlarged) {
      cursor.set(0,0)
      lamp.set(0,0)
      const size = world.assets[active].size
      zoomFactor = stackedView(w,h) ? 1.12 : size.x > 1.45 * size.y ? 1.53 : 1.16
    }
    wake()
  }
  root.addEventListener('pointermove', e => {
    if (!enlarged || e.target !== canvas && e.target !== grab) return
    cursor.set(2*e.clientX/w - 1,1 - 2*e.clientY/h)
    wake()
  })
  window.addEventListener('keydown',e => {
    if (enlarged && e.key === 'Escape' && !root.hidden) magnify()
  })
  const navigation = tourNavigation(root, (position, requested = hall) => {
    const sameRoute = requested === hall || p <= choiceEnd
    hall = requested
    // Adjacent stops travel through the gallery. Skip intervening spins when
    // jumping several chapters, without loading each high-resolution object.
    if (sameRoute && Math.abs(stationAt(position,hall) - stationAt(p,hall)) <= 1) {
      scrollToStage(position)
      return
    }
    direction = Math.sign(position - p)
    scrollToStage(position,true)
    p = target = position
    if (!media.matches) canvas.animate([{ opacity:0.18 },{ opacity:1 }],{ duration:360, easing:'ease-out' })
    wake()
  }, magnify, value => { zoomFactor = value; wake() })
  grab.addEventListener('dblclick',magnify)
  canvas.addEventListener('click', event => {
    if (!museumReady || active !== -1 || travel || p < hallArrival - .01) return
    const i = stationAt(p,hall)
    const a = world.assets[i]
    center.copy(a.home).project(camera)
    const dx = event.clientX - (center.x+1)*w/2, dy = event.clientY - (1-center.y)*h/2
    if (center.z < 1 && Math.abs(dx) < Math.min(.21*w,.19*h) && Math.abs(dy) < .24*h)
      navigation.jump(i)
  })
  let exit: { start?: number; resolve: () => void } | undefined
  let updatePool: ReturnType<typeof preparePool>
  world.architecture
    .then(() => {
      updatePool = preparePool(canvas, world.scene, camera)
      museumReady = true
      p = target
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
    if (travel && museumReady && !exit) {
      const u = media.matches ? 1 : clamp((time - travel.start) / travel.duration)
      p = target = MathUtils.lerp(travel.from,travel.to,u)
      window.scrollTo({top:p * maxScroll,behavior:'instant'})
      if (u === 1) travel = undefined
    } else if (!exit) {
      p = !museumReady ? 0 : media.matches ? target : MathUtils.lerp(p, target, 1 - Math.exp(-dt * 19))
      if (Math.abs(p - target) < 0.000012) p = target
    }
    if (!travel && p <= branchStart && target <= branchStart) hall = 1
    const next = stationAt(p,hall)
    const destination = stationAt(target,hall)
    const prefetch = `${next}/${destination}/${direction}`
    if (museumReady && !exit && target >= branchStart && prefetch !== lastPrefetch) {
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
    cameraAt(p, eye, aim, hall)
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
      eye.z += opening * 15
      aim.x -= opening * 1.15
    }
    camera.position.copy(eye)
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    if (museumReady) {
      phase = media.matches ? dusk : MathUtils.clamp(dusk,phase - dt / 1.65,phase + dt / 1.65)
      const light = ease(phase)
      const first = stations[next].number === 1
      const approach = range(p,first ? branchStart : stations[next-1].end,stations[next].start)
      const lastBay = !first && approach < .5
      world.setTime(light,entry,lastBay ? next-1 : next,ease(first ? approach : Math.abs(approach*2-1)))
      view.dusk.value = light
      if (root.classList.contains('twilight') !== (phase >= .5)) {
        root.classList.toggle('twilight',phase >= .5)
        text.refresh(hero)
        text.refresh(entranceMenu)
      }
      if (twilight.hidden !== (entry > .19)) twilight.hidden = entry > .19
    }
    const index = p > stations[next].start && p < stations[next].end ? next : -1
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
        world.display(active,false)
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
    const waterMoving = !blend && !!updatePool?.(time * 0.001, view.dusk.value, !media.matches)
    if (blend < 0.5) enlarged = false
    const level = Number(enlarged)
    magnification = media.matches || Math.abs(level - magnification) < 0.002
      ? level : MathUtils.lerp(magnification,level,1 - Math.exp(-dt * 12))
    const relighting = enlarged && !media.matches && lamp.distanceToSquared(cursor) > .00003
    if (relighting) lamp.lerp(cursor,1 - Math.exp(-dt * 14))
    else lamp.copy(cursor)
    view.lens.value = magnification
    const narrow = stackedView(w,h)
    const scanning = painting && narrow && q > 0.24 && q < 0.98
    navigation.render(museumReady && !scanning ? p : 0, next, !painting && blend > 0.85, enlarged, zoomFactor)
    if (blend > 0) {
      active = index
      const a = world.assets[index]
      if (a.pivot.parent !== world.front) world.display(index,true)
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
      let nx = narrow ? 0 : 0.36 * (1 - magnification)
      const closeWidth = Math.min(0.89, 0.95 - Math.abs(nx))
      const close = Math.min(frustumH * 2.55 / a.size.y, frustumH * camera.aspect * closeWidth / width)
      const scale = MathUtils.lerp(whole, Math.max(whole, close), zoom) * (station.focusScale ?? 1)
        * (1 + magnification * (zoomFactor - 1))
      const projectedHeight = scale * a.size.y / frustumH
      const restY = narrow ? Math.max(-0.35, Math.min(-0.2, whole * a.size.y / frustumH - 0.69))
        : wideObject ? -0.13 : -0.025
      // At magnification, move the top and bottom edges through the viewport in reading order.
      const scan = ease(range(q, 0.42, 0.83))
      const readingHeight = narrow ? Math.min(0.62, projectedHeight * 0.76) : 0.84
      let ny = (restY + 2 * (station.focusLift ?? 0)) * (1 - zoom) * (1 - magnification)
        + zoom * (scan * 2 - 1) * Math.max(0, projectedHeight - readingHeight)
      // At macro scale the edges remain reachable with the same light gesture.
      nx -= lamp.x * magnification * Math.max(0,scale * width / (frustumH*camera.aspect) - .81)
      ny -= lamp.y * magnification * Math.max(0,projectedHeight - .72)
      desired.set(nx * viewingDepth * fov * camera.aspect, ny * viewingDepth * fov, -viewingDepth)
      camera.localToWorld(desired)
      a.pivot.position.lerpVectors(a.home, desired, blend)
      if (!media.matches) a.pivot.position.y += Math.sin(Math.PI * blend) * Math.min(.21,station.span*.44)
      a.pivot.scale.setScalar(MathUtils.lerp(1, scale, blend))
      const turn = q - Math.sin(q * 2 * Math.PI) * 0.065
      spin.setFromAxisAngle(axis, painting ? 0 : Math.PI * 2 * turn)
      if (!media.matches && station.support === 'plinth') {
        const arc = wideObject ? .26 : .15
        spin.premultiply(pitch.setFromAxisAngle(horizontal,arc * Math.sin(Math.PI*q)**2))
      }
      world.focusLight(index,blend,turn,magnification,lamp)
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
      ballX = enlarged ? w / 2 : ((center.x + 1) * w) / 2
      ballY = enlarged ? h / 2 : ((1 - center.y) * h) / 2
      ballRadius = Math.max(65, Math.min(w * 0.39, h * 0.34))
      if (blend > 0.45) {
        const bw = enlarged ? w : Math.min(w * 0.9, Math.max(120, ((scale * width) / frustumH) * h + 45))
        const bh = Math.max(110, ((scale * a.size.y) / frustumH) * h + 38)
        const top = enlarged ? 0 : Math.max(0, ballY - bh / 2)
        const bottom = enlarged ? h : Math.min(h, ballY + bh / 2)
        Object.assign(grab.style, {
          display: 'block',
          left: enlarged ? '0' : ballX - bw * 0.5 + 'px',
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
      const reveal = ease(range(q, 0, painting ? 0.12 : .17))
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
    if ((museumReady && (travel || phase !== dusk || p !== target)) || waterMoving || magnification !== level || relighting) wake()
  }

  function scrollToStage(progress: number, instant = false) {
    travel = undefined
    if (!instant && !media.matches && museumReady && p !== progress) {
      const enterHall = progress === entryButtonStop && p < entryButtonStop
      const climb = progress === entranceMenuStop && p < entranceMenuStop
      // Skip only the still part of the menu. The ink dissolves before the
      // doors open, and adjacent works keep their full lift and return arcs.
      const from = enterHall ? Math.max(p,entranceMenuStop*1.19) : p
      const crossing = Math.min(p,progress) <= choiceEnd && Math.max(p,progress) >= hallArrival
      const duration = enterHall ? 3480 : climb ? 2280 : crossing ? (hall === 4 ? 5800 : 4700) :
        MathUtils.clamp(Math.abs(progress - from) * routeScreens * 635,950,3200)
      travel = {from, to:progress, start:performance.now(), duration}
      direction = Math.sign(progress - p)
      wake()
      return
    }
    const scrollRange = Math.max(0, root.offsetHeight - window.innerHeight)
    window.scrollTo({ top: progress * scrollRange, behavior: 'instant' })
  }

  root.addEventListener('wheel', (event) => {
    if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY) return
    if (event.target instanceof Element && event.target.closest('dialog, .tour-list')) return
    // Limit a single wheel impulse without changing touch or chapter navigation.
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? h : 1
    const distance = MathUtils.clamp(event.deltaY * unit * .56, -.26 * h, .26 * h)
    travel = undefined
    event.preventDefault()
    window.scrollBy({top:distance,behavior:'instant'})
  }, {passive:false})
  root.addEventListener('touchstart',() => { travel = undefined },{passive:true})
  enter.addEventListener('click', () => scrollToStage(entryButtonStop))
  window.addEventListener(
    'scroll',
    () => {
      if (root.hidden) return
      if (travel && Math.abs(scrollY - target * maxScroll) < 1.1) return
      travel = undefined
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
    resume(atMenu = false, params?: URLSearchParams) {
      if (root.hidden) return
      root.classList.remove('leaving')
      requestedResize = true
      focusEntry = false
      const exhibit = params?.get('exhibit')
      const initial = stations.find(s => s.file === exhibit)
      const route = params?.get('hall')
      hall = initial?.hall ?? (route === '4' ? 4 : 1)
      p = target = initial ? exhibitStop(initial) : atMenu ? entranceMenuStop :
        route === 'foyer' ? entryButtonStop : route === '1' || route === '4' ? hallArrival : 0
      scrollToStage(target, true)
      setOverlay(hero, Number(!loadFailed && (!atMenu || !museumReady)))
      setOverlay(entranceMenu, Number(loadFailed || (atMenu && museumReady)))
      text.preload(entranceMenu)
      wake()
    },
    dissolve() {
      travel = undefined
      if (media.matches || document.hidden || renderer.getContext().isContextLost()) return
      return new Promise<void>((resolve) => {
        exit = { resolve }
        wake()
      })
    },
  }
}
