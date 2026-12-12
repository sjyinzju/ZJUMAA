import {
  AmbientLight,
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  Shape,
  SpotLight,
  type Object3D,
  SRGBColorSpace,
  Vector3,
  type Vector2,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { loadImage, loadModel } from './assets'
import { makePainting, upgradePainting } from './painting'
import { stations } from './route'
import { idle } from './idle'
import { gilding } from './gilding'
import { architectureLighting } from './atmosphere'

const paper = new MeshStandardMaterial({ color: 0xdedcd1, roughness: 0.84, vertexColors: true })
const metal = new MeshStandardMaterial({ color: 0x625443, metalness: 0.52, roughness: 0.46 })
const bed = new MeshStandardMaterial({ color: 0x988c79, roughness: 0.89 })
function block(w: number, h: number, d: number, radius: number, material: MeshStandardMaterial) {
  return new Mesh(new RoundedBoxGeometry(w, h, d, 2, radius), material)
}
function contactTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 64)
  grad.addColorStop(0, 'rgba(49,39,26,.46)')
  grad.addColorStop(0.55, 'rgba(60,50,40,.2)')
  grad.addColorStop(1, 'rgba(70,61,54,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  const map = new CanvasTexture(c)
  map.colorSpace = SRGBColorSpace
  return new MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  })
}
const contact = contactTexture()
function shade(w: number, d: number, y: number) {
  const plane = new Mesh(new PlaneGeometry(w, d), contact)
  plane.rotation.x = -Math.PI / 2
  plane.position.y = y
  return plane
}

function plinth(i: number) {
  const station = stations[i]
  const [w, h, d] = station.base
  const group = new Group()
  group.position.set(station.x, 0, station.z)
  const body = block(w, h - 0.08, d, 0.006, paper)
  body.position.y = (h + 0.01) * 0.5
  const top = block(w, 0.028, d, 0.004, paper)
  top.position.y = h - 0.014
  const reveal = block(w - 0.022, 0.012, d - 0.022, 0.002, metal)
  reveal.position.y = h - 0.032
  const foot = block(w - 0.075, 0.046, d - 0.075, 0.004, metal)
  foot.position.y = 0.023
  for (const slab of [body, top]) {
    const position = slab.geometry.getAttribute('position')
    const colors = []
    for (let j = 0; j < position.count; j++) {
      const value = 0.53 + 0.47 * (position.getY(j) + slab.position.y) / h
      colors.push(value, value, value)
    }
    slab.geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  }
  group.add(foot, body, reveal, top, shade(w * 1.83, d * 1.9, 0.009))
  const shadow = shade(w * 0.88, d * 0.65, h + 0.002)
  group.add(shadow)
  group.rotation.y = station.yaw
  return { group, shadow }
}

function lights(scene: Scene, shadows: boolean) {
  const sky = new HemisphereLight(0xe1eeff, 0x988773, 0.92)
  const sun = new DirectionalLight(0xffebce, 2.32)
  sun.target.position.set(0, 0, -17)
  sun.position.set(-26, 38, 29)
  if (shadows) {
    sun.castShadow = true
    Object.assign(sun.shadow.camera, {
      left: -40,
      right: 40,
      top: 41,
      bottom: -41,
      near: 1,
      far: 133,
    })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.00022
    sun.shadow.normalBias = 0.016
  }
  const ambient = new AmbientLight(0xfff5e5, 0.15)
  scene.add(sun.target, sky, sun, ambient)
  const day = new Color(0xffebce), night = new Color(0x9cbaff)
  return {
    sun,
    setTime(t: number) {
      sky.intensity = 0.91 - t * 0.57
      ambient.intensity = 0.15 - t * 0.105
      sun.intensity = 2.38 - t * 2.21
      sun.color.lerpColors(day,night,t)
      scene.environmentIntensity = .395 - t * .315
    },
  }
}

export function makeWorld(renderer: WebGLRenderer, camera: PerspectiveCamera, wake: () => void) {
  const scene = new Scene(),
    front = new Scene()
  scene.background = new Color(0xd7deda)
  const pmrem = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const reflection = pmrem.fromScene(room, 0.035)
  scene.environment = front.environment = reflection.texture
  scene.environmentIntensity = front.environmentIntensity = 0.41
  room.dispose()
  pmrem.dispose()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const outdoors = lights(scene, true)
  const studio = lights(front, false)
  const main = studio.sun
  const rim = new DirectionalLight(0xffe1a8, 0)
  const torch = new SpotLight(0xffedd1,0,5,.37,.92)
  front.add(rim,torch,torch.target)
  // The display case has its own soft light. A single source follows the
  // occupied bay and fades out between stands instead of lighting every object.
  const track = new SpotLight(0xffedd1,0,5,.37,.92)
  scene.add(track,track.target)
  // The broad gallery light becomes a raking key as the exhibit leaves its stand.
  const sunPosition = main.position.clone(), keyColor = new Color(0xffebce)
  const key = new Vector3()
  function focusLight(i: number, blend: number, turn: number, lens: number, cursor: Vector2) {
    const s = stations[i]
    const paper = s.kind === 'painting'
    const stone = s.support === 'wedge'
    const arc = paper ? 0 : Math.sin(turn * Math.PI * 2)
    key.set(-1.35 + 0.55 * arc, 1.48, paper ? 2.4 : stone ? 0.42 : 1.15)
    key.applyQuaternion(camera.quaternion).multiplyScalar(29).add(main.target.position)
    main.position.lerpVectors(sunPosition, key, blend)
    main.color.lerpColors(outdoors.sun.color,keyColor,blend)
    main.intensity = outdoors.sun.intensity * (1-blend) + blend * (paper ? 1.39 : stone ? 1.8 : 3.27) * (1-.72*lens)
    rim.position.set(1.6, 0.7 + arc * 0.5, -1.25).applyQuaternion(camera.quaternion)
    rim.intensity = blend * (paper ? 0 : stone ? 0.82 : 3.35)
    front.environmentIntensity = scene.environmentIntensity * (1-blend) + blend * (paper ? .49 : stone ? .32 : .68) * (1-.35*lens)
    // Carry the light from the mount into the foreground pass, then hand
    // the same spotlight over to the visitor when the lens opens.
    torch.intensity = (1-blend)*track.intensity + lens*(stone ? 11 : 19)
    if (blend < 1) {
      torch.position.copy(track.position)
      torch.target.position.copy(track.target.position)
    } else if (lens > 0) {
      torch.position.set(cursor.x*1.88-.32,cursor.y*1.72+.46,-.4)
      torch.target.position.set(cursor.x*.82,cursor.y*.62,-1.95)
      camera.localToWorld(torch.position)
      camera.localToWorld(torch.target.position)
    }
  }
  const rooms = { 1: new Group(), 4: new Group() }
  scene.add(rooms[1], rooms[4])
  const supports = stations.map((_, i) => plinth(i))
  supports.forEach((p,i) => {
    p.group.traverse((o) => {
      if (o instanceof Mesh && o.material === paper) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    rooms[stations[i].hall].add(p.group)
  })
  const assets = stations.map((s) => {
    const pivot = new Group()
    rooms[s.hall].add(pivot)
    return {
      pivot,
      home: new Vector3(s.x, s.base[1], s.z),
      size: new Vector3(),
      preview: undefined as Object3D | undefined,
      grains: undefined as ReturnType<typeof gilding> | undefined,
      detail: undefined as Object3D | undefined,
      pending: false,
    }
  })
  let revision = 0
  const anisotropy = renderer.capabilities.getMaxAnisotropy()
  const previews = Promise.all([
    loadModel('previews/objects.glb'),
    Promise.all(stations.map(s => s.kind === 'painting' ? loadImage('previews/' + s.file + '.jpg') : null)),
  ]).then(([objects, scans]) => {
    stations.forEach((station, i) => {
      const model = scans[i]
        ? makePainting(scans[i], anisotropy)
        : objects.getObjectByName('preview_' + station.file)!.removeFromParent()
      const asset = assets[i]
      fit(i, model, asset.size)
      asset.preview = model
      asset.grains = gilding(model, asset.size)
      asset.pivot.add(model,asset.grains)
      mount(i, model)
    })
  })
  let facade: ReturnType<typeof architectureLighting>
  let previousLight = -1
  function setTime(light: number, entry: number, i: number, weight: number) {
    facade.update(light,entry)
    // Keep both open doorways visible from the crossing. Once inside,
    // the opaque walls hide the opposite gallery and all its mounts.
    rooms[1].visible = camera.position.z < -13 && camera.position.z > -31
    rooms[4].visible = camera.position.x > -4 && camera.position.z < 2
    const station = stations[i]
    track.target.position.copy(assets[i].home)
    track.position.set(1.15,1.95,1.15).applyAxisAngle(up,station.yaw).add(track.target.position)
    track.intensity = weight * (station.kind === 'painting' ? 5 + light*15 : 8 + light*29)
    if (light === previousLight) return
    previousLight = light
    outdoors.setTime(light)
    studio.setTime(light)
    paper.emissive.setRGB(.19 * light,.145 * light,.083 * light)
    revision++
  }
  const up = new Vector3(0,1,0)
  const architecture = Promise.all([
    loadModel('models/museum.glb'),
    loadImage('models/campus-horizon.jpg'),
    previews,
  ]).then(([building, horizon]) => {
    facade = architectureLighting(building,horizon,anisotropy)
    scene.add(building,facade.sky)
    renderer.shadowMap.needsUpdate = true
    revision++
    wake()
  })
  function fit(i: number, model: Object3D, size: Vector3) {
    const station = stations[i]
    const bounds = new Box3().setFromObject(model)
    const center = bounds.getCenter(new Vector3())
    bounds.getSize(size)
    const span = station.kind === 'painting' || station.support === 'wedge'
      ? size.y : Math.max(size.x, size.y, size.z)
    const scale = station.span / span
    model.scale.multiplyScalar(scale)
    model.position.copy(center).multiplyScalar(-scale)
    size.multiplyScalar(scale)
  }

  function mount(i: number, model: Object3D) {
    const asset = assets[i], station = stations[i]
    const lift = station.support === 'pins' ? 0.027 : station.support === 'scroll' ? 0.14 : 0
    asset.home.y += asset.size.y / 2 + lift
    asset.pivot.position.copy(asset.home)
    if (station.support === 'pins') {
      // Take the support heights from the actual blade silhouette.
      const bounds = [-0.24, 0.24]
      const nearest = bounds.map(() => Infinity)
      asset.pivot.updateMatrixWorld(true)
      const v = new Vector3()
      model.traverse((o) => {
        if (!(o instanceof Mesh)) return
        const a = o.geometry.getAttribute('position')
        for (let j = 0; j < a.count; j++) {
          v.fromBufferAttribute(a, j).applyMatrix4(o.matrixWorld)
          bounds.forEach((x, k) => {
            if (Math.abs(v.x - asset.home.x - x * asset.size.x) < asset.size.x * 0.06)
              nearest[k] = Math.min(nearest[k], v.y - stations[i].base[1])
          })
        }
      })
      bounds.forEach((x, k) => {
        const h = Number.isFinite(nearest[k]) ? Math.max(0.018, nearest[k] + 0.007) : lift + 0.1
        const pin = block(0.012, h, 0.023, 0.003, metal)
        pin.position.set(x * asset.size.x, stations[i].base[1] + h / 2, 0)
        supports[i].group.add(pin)
      })
    }
    if (station.support === 'wedge') {
      const section = new Shape()
      section.moveTo(-0.56, 0)
      section.lineTo(0.54, 0)
      section.lineTo(0.54, 0.024)
      section.lineTo(-0.56, 0.268)
      section.closePath()
      const wedge = new Mesh(
        new ExtrudeGeometry(section, {
          depth: 0.23,
          bevelEnabled: true,
          bevelSize: 0.003,
          bevelThickness: 0.003,
          bevelSegments: 2,
        }),
        bed,
      )
      wedge.position.set(0, stations[i].base[1] + 0.002, -0.125)
      supports[i].group.add(wedge)
      // Shallow padded lips below the separate obverse and reverse stone chips.
      for (const [x, inner, outer, top] of [
        [-0.43, 0.102, 0.166, 0.005], [-0.26, -0.122, -0.168, 0.017],
      ]) {
        const ledge = block(0.092, 0.008, Math.abs(outer - inner), 0.002, bed)
        ledge.position.set(x, station.base[1] + top - 0.004, (inner + outer) / 2)
        supports[i].group.add(ledge)
      }
    }
    if (station.support === 'scroll') {
      const height = lift + asset.size.y - 0.016
      for (const x of [-0.25, 0.25]) {
        const leg = block(0.023, height, 0.029, 0.004, metal)
        leg.position.set(asset.size.x * x, station.base[1] + height / 2, -0.043)
        supports[i].group.add(leg)
      }
    }
    asset.pivot.rotation.y = station.yaw
  }

  function display(i: number, focused: boolean) {
    const a = assets[i]
    const layer = focused ? front : rooms[stations[i].hall]
    if (a.pivot.parent !== layer) layer.add(a.pivot)
    // Gallery silhouettes and the pool reflection never need the macro mesh.
    // Keep its texture and lighting program resident in the foreground only.
    if (!a.detail || a.detail === a.preview) return
    a.detail.visible = focused
    a.preview!.visible = !focused
  }

  async function refine(i: number) {
    const a = assets[i], s = stations[i]
    if (s.kind === 'painting') {
      const scan = await loadImage('paintings/' + s.file + '.webp')
      await idle()
      upgradePainting(a.preview as Group, scan, anisotropy)
      renderer.initTexture(scan)
      a.detail = a.preview
    } else {
      const model = await loadModel('models/' + s.file + '.glb')
      const maps = new Set<NonNullable<MeshStandardMaterial['map']>>()
      model.traverse(o => {
        if (!(o instanceof Mesh)) return
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const map of [m.map, m.normalMap, m.roughnessMap, m.bumpMap]) if (map) maps.add(map)
        }
      })
      for (const map of maps) {
        await idle()
        renderer.initTexture(map)
      }
      await renderer.compileAsync(model, camera, front)
      const size = new Vector3()
      fit(i, model, size)
      model.position.y += (size.y - a.size.y) / 2
      a.pivot.add(model)
      a.detail = model
      display(i,a.pivot.parent === front)
    }
    revision++
    wake()
  }

  let queue: number[] = []
  let working = 0
  function pump() {
    while (working < 2 && queue.length) {
      const i = queue.shift()!, a = assets[i]
      if (a.pending || a.detail) continue
      a.pending = true
      working++
      refine(i).catch(error => console.warn('Exhibit detail:', stations[i].file, error))
        .finally(() => {
          working--
          a.pending = false
          pump()
        })
    }
  }
  function preload(current: number, destination: number, direction: number) {
    const order = [destination, current, destination + direction, current + direction,
      destination + 2 * direction, destination - direction]
    queue = [...new Set(order)].filter(i => stations[i]?.hall === stations[current].hall)
    pump()
  }

  return {
    scene,
    front,
    assets,
    supports,
    display,
    focusLight,
    setTime,
    architecture,
    preload,
    get revision() {
      return revision
    },
  }
}
