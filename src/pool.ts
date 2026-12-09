import {
  Box3,
  Group,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { cameraAt } from './route'

const water = {
  name: 'South reflecting basin',
  uniforms: {
    tDiffuse: { value: null },
    textureMatrix: { value: new Matrix4() },
    color: { value: null },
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
    varying vec4 projected;
    varying vec3 point;
    void main() {
      vec2 p = point.xz;
      float swell = sin(p.x * 1.7 + p.y * 2.9 + 1.4 * sin(p.x * .41 - p.y * .72));
      float phase = p.y * 12.1 + p.x * 3.2 + 2.1 * sin(p.x * .76 + p.y * .5);
      float ripple = sin(phase) * (1. - smoothstep(.65, 3., fwidth(phase)));
      vec2 uv = projected.xy / projected.w;
      uv += vec2(.0010 * swell + .00065 * ripple, .0019 * swell + .0027 * ripple);
      vec3 reflected = texture2D(tDiffuse, uv).rgb * .58
        + texture2D(tDiffuse, uv + vec2(.0011, .0026)).rgb * .21
        + texture2D(tDiffuse, uv - vec2(.0011, .0026)).rgb * .21;
      float grazing = 1. - max(0., normalize(cameraPosition - point).y);
      vec3 basin = vec3(.018, .045, .042) + .005 * swell;
      vec3 c = mix(basin, reflected * vec3(.38, .52, .53), .14 + .68 * pow(grazing, 2.5));
      c += .007 * max(ripple, 0.) * max(swell, 0.);
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

// Fit the one-time reflection texture to the water surface, including rippled edges.
function basinCamera(bounds: Box3, viewer: PerspectiveCamera) {
  const camera = viewer.clone()
  const aim = bounds.getCenter(new Vector3())
  cameraAt(0, camera.position, new Vector3())
  if (viewer.aspect < 0.95) camera.position.z += 8
  camera.lookAt(aim)
  camera.updateMatrixWorld()
  const projected = new Box3()
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const z of [bounds.min.z, bounds.max.z]) {
      const p = new Vector3(x, aim.y, z).applyMatrix4(camera.matrixWorldInverse)
      projected.expandByPoint(p.multiplyScalar(-camera.near / p.z))
    }
  }
  projected.expandByVector(projected.getSize(new Vector3()).multiplyScalar(0.08))
  const { min, max } = projected
  camera.projectionMatrix.makePerspective(min.x, max.x, max.y, min.y, camera.near, camera.far)
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  return camera
}

export function preparePool(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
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
    textureWidth: 768,
    textureHeight: 192,
    multisample: 0,
    clipBias: 0.0005,
  })
  bounds.getCenter(pool.position)
  pool.rotation.x = -Math.PI / 2
  pool.updateMatrixWorld()
  poolMesh.visible = false
  scene.add(pool)
  // Reflector uses its oblique clipping plane to reject geometry below the water.
  // The target stays in linear HDR; the display material applies the output transform.
  pool.onBeforeRender(
    renderer,
    scene,
    basinCamera(bounds, camera),
    geometry,
    pool.material as ShaderMaterial,
    new Group(),
  )
  pool.onBeforeRender = () => {}
}
