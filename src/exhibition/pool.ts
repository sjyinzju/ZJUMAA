import {
  Box3,
  Frustum,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Scene,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

const water = {
  name: 'South reflecting basin',
  uniforms: {
    tDiffuse: { value: null },
    textureMatrix: { value: new Matrix4() },
    color: { value: null },
    time: { value: 0 },
    touch: { value: new Vector3(0,0,-10) },
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 projected;
    varying vec3 point;
    void main() {
      projected = textureMatrix * vec4(position, 1.);
      point = (modelMatrix * vec4(position, 1.)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec3 touch;
    varying vec4 projected;
    varying vec3 point;
    void main() {
      vec2 p = point.xz;
      float broad = dot(p, vec2(.64, 1.47)) - time * 1.22;
      float swell = sin(broad + .72 * sin(dot(p, vec2(.41, -.62)) - time * .53));
      float crossSwell = sin(dot(p, vec2(-1.45, .94)) - time * 1.53 + .35 * sin(broad));
      float phase = p.y * 10.9 + p.x * 3.1 - time * 2.8 + 1.7 * crossSwell;
      float ripple = sin(phase) * (1. - smoothstep(.65, 3., fwidth(phase)));
      vec2 uv = projected.xy / projected.w;
      uv += vec2(.00092 * crossSwell + .00048 * ripple, .00175 * swell + .00185 * ripple);
      vec2 wave=p-touch.xy;
      float age=max(0.,time-touch.z);
      float d=length(wave);
      float ring=d-age*2.4;
      float crest=sin(16.*ring)*exp(-3.1*ring*ring-1.05*age);
      crest*=1.-smoothstep(1.,3.5,fwidth(d)*16.);
      uv+=wave/max(.04,d)*crest*vec2(.017,.043);
      vec3 reflected = texture2D(tDiffuse, uv).rgb * .58
        + texture2D(tDiffuse, uv + vec2(.0011, .0026)).rgb * .21
        + texture2D(tDiffuse, uv - vec2(.0011, .0026)).rgb * .21;
      float grazing = 1. - max(0., normalize(cameraPosition - point).y);
      vec3 basin = vec3(.018, .045, .042) + .005 * swell;
      vec3 c = mix(basin, reflected * vec3(.64, .78, .80), .18 + .74 * pow(grazing, 2.5));
      c += vec3(1.,.85,.57)*.48*max(0.,crest);
      c += .007 * max(ripple, 0.) * max(swell, 0.);
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

export function preparePool(canvas: HTMLCanvasElement, scene: Scene, camera: PerspectiveCamera) {
  let poolMesh: Mesh | undefined
  scene.traverse((object) => {
    if (
      object instanceof Mesh &&
      !Array.isArray(object.material) &&
      object.material.name === 'Museum | Pool glaze'
    )
      poolMesh = object
  })
  if (!poolMesh) return
  const bounds = new Box3().setFromObject(poolMesh, true)
  const size = bounds.getSize(new Vector3())
  const geometry = new PlaneGeometry(size.x, size.z)
  const pool = new Reflector(geometry, {
    shader: water,
    textureWidth: 960,
    textureHeight: 540,
    multisample: 0,
    clipBias: 0.0005,
  })
  bounds.getCenter(pool.position)
  pool.rotation.x = -Math.PI / 2
  pool.updateMatrixWorld()
  poolMesh.visible = false
  scene.add(pool)
  // Only the ripples move while the viewer is standing still. Reuse the HDR
  // reflection until the real camera or the sun moves.
  const frustum = new Frustum()
  const projection = new Matrix4(), previous = new Matrix4()
  const { time, touch } = (pool.material as ShaderMaterial).uniforms
  const reflect = pool.onBeforeRender
  let previousLight = -1, light = 0
  pool.onBeforeRender = function(...args) {
    if (previousLight === light && previous.equals(projection)) return
    previousLight = light
    previous.copy(projection)
    reflect.apply(pool,args)
  }
  const point = new Vector3()
  const stir = (event: PointerEvent) => {
    if (!pool.visible || !time.value || event.pointerType === 'touch' && event.type === 'pointermove') return
    if (event.type === 'pointermove' && time.value - touch.value.z < .76) return
    point.set(event.clientX / canvas.clientWidth * 2 - 1, 1 - event.clientY / canvas.clientHeight * 2, .5)
      .unproject(camera).sub(camera.position)
    if (point.y >= 0) return
    point.multiplyScalar((pool.position.y-camera.position.y)/point.y).add(camera.position)
    if (point.x >= bounds.min.x && point.x <= bounds.max.x && point.z >= bounds.min.z && point.z <= bounds.max.z)
      touch.value.set(point.x,point.z,time.value)
  }
  canvas.addEventListener('pointerdown',stir)
  canvas.addEventListener('pointermove',stir)
  return (seconds: number, dusk: number, moving: boolean) => {
    light = dusk
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    pool.visible = camera.position.z >= -11.7 && frustum.intersectsBox(bounds)
    time.value = moving ? seconds : 0
    return pool.visible && moving
  }
}
