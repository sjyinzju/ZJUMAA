import {
  AmbientLight,
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  ExtrudeGeometry,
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
  TextureLoader,
  SRGBColorSpace,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { loadPainting } from './painting'
import { stations } from './route'
import { idle } from './idle'

const paper = new MeshStandardMaterial({ color: 0xe6e1d5, roughness: 0.84 })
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
  const body = block(w, h - 0.03, d, 0.009, paper)
  body.position.y = (h + 0.03) * 0.5
  const foot = block(w - 0.06, 0.036, d - 0.06, 0.004, bed)
  foot.position.y = 0.018
  group.add(foot, body, shade(w * 1.66, d * 1.72, 0.009))
  const shadow = shade(w * 0.88, d * 0.65, h + 0.002)
  group.add(shadow)
  group.rotation.y = station.yaw
  return { group, shadow }
}

function lights(scene: Scene, shadows: boolean) {
  const sky = new HemisphereLight(0xe9f0fc, 0x908271, 1.12)
  const sun = new DirectionalLight(0xffe3b8, 2.1)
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
  scene.add(sun.target, sky, sun, new AmbientLight(0xfff5e5, 0.15))
}

export function makeWorld(renderer: WebGLRenderer, camera: PerspectiveCamera, wake: () => void) {
  const scene = new Scene(),
    front = new Scene()
  scene.background = new Color(0xd7deda)
  const pmrem = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const reflection = pmrem.fromScene(room, 0.035)
  scene.environment = front.environment = reflection.texture
  scene.environmentIntensity = front.environmentIntensity = 0.63
  room.dispose()
  pmrem.dispose()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  lights(scene, true)
  lights(front, false)
  const supports = stations.map((_, i) => plinth(i))
  supports.forEach((p) => {
    p.group.traverse((o) => {
      if (o instanceof Mesh && o.material === paper) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    scene.add(p.group)
  })
  const assets = stations.map((s) => {
    const pivot = new Group()
    scene.add(pivot)
    return {
      pivot,
      home: new Vector3(s.x, s.base[1], s.z),
      size: new Vector3(),
      loaded: false,
      pending: false,
    }
  })
  const loader = new GLTFLoader()
  let revision = 0
  const url = (name: string) => import.meta.env.BASE_URL + 'models/' + name + '.glb'
  const architecture = Promise.all([
    loader.loadAsync(url('museum')),
    new TextureLoader().loadAsync(import.meta.env.BASE_URL + 'models/campus-horizon.jpg'),
  ]).then(([result, horizon]) => {
    horizon.mapping = EquirectangularReflectionMapping
    horizon.colorSpace = SRGBColorSpace
    scene.background = horizon
    result.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return
      const m = Array.isArray(o.material) ? o.material[0] : o.material
      o.castShadow = !m.transparent && !/water|reflection|sunlight|shadow/i.test(m.name)
      o.receiveShadow = true
    })
    scene.add(result.scene)
    renderer.shadowMap.needsUpdate = true
    revision++
    wake()
  })
  function request(i: number) {
    const asset = assets[i]
    if (asset.pending) return
    const station = stations[i]
    asset.pending = true
    const modelReady = station.kind === 'painting'
      ? loadPainting(station.file, renderer.capabilities.getMaxAnisotropy())
      : loader.loadAsync(url(station.file)).then((gltf) => gltf.scene)
    modelReady
      .then(async (model) => {
        const maps = new Set<NonNullable<MeshStandardMaterial['map']>>()
        model.traverse((o) => {
          if (!(o instanceof Mesh)) return
          for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
            if (material.map) maps.add(material.map)
            if (material.normalMap) maps.add(material.normalMap)
            if (material.bumpMap) maps.add(material.bumpMap)
          }
        })
        for (const map of maps) {
          await idle()
          renderer.initTexture(map)
        }
        await renderer.compileAsync(model, camera, front)
        const b = new Box3().setFromObject(model)
        const center = b.getCenter(new Vector3())
        b.getSize(asset.size)
        const scale = station.span / (station.kind === 'painting' || station.support === 'wedge'
          ? asset.size.y : Math.max(asset.size.x, asset.size.y, asset.size.z))
        model.scale.multiplyScalar(scale)
        model.position.copy(center).multiplyScalar(-scale)
        asset.size.multiplyScalar(scale)
        const lift = station.support === 'pins' ? 0.027 : station.support === 'scroll' ? 0.14 : 0
        asset.home.y += asset.size.y / 2 + lift
        asset.pivot.position.copy(asset.home)
        asset.pivot.add(model)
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
        asset.loaded = true
        revision++
        wake()
      })
      .catch((e) => {
        asset.pending = false
        console.error('Exhibit load failed', station.file, e)
      })
  }
  return {
    scene,
    front,
    assets,
    supports,
    architecture,
    request,
    get revision() {
      return revision
    },
  }
}
