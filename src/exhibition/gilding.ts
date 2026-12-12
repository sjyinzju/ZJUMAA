import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Mesh, Points, ShaderMaterial, Vector3,
  type Object3D } from 'three'

// Register the grains to the light model once. Both detail levels share its
// pivot, so the sweep also follows a hand-turned object on its way back.
export function gilding(model: Object3D, span: number) {
  model.updateMatrixWorld(true)
  const samples: number[] = []
  const point = new Vector3()
  model.traverse(child => {
    if (!(child instanceof Mesh)) return
    const positions = child.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i += 3) {
      point.fromBufferAttribute(positions,i).applyMatrix4(child.matrixWorld)
      samples.push(point.x,point.y,point.z)
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(samples,3))
  const material = new ShaderMaterial({
    uniforms: { span:{ value:span }, phase:{ value:0 }, ratio:{ value:1 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `uniform float span, phase, ratio;
      varying float light;
      void main() {
        float seed = fract(sin(float(gl_VertexID)*43.17)*4981.5);
        float release = 1.-phase;
        float wave = position.y/span*4.5+release*4.;
        float angle = release*(1.6+seed*.9);
        vec3 p = position;
        p.xz = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
        p += span*release*vec3(.31*cos(wave)+.15*(seed-.5),.44*(seed-.32),.27*sin(wave+seed));
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        light = sin(phase*3.14159)*(.24+.76*pow(seed,3.));
        gl_PointSize = ratio*(1.4+2.7*seed);
      }`,
    fragmentShader: `varying float light;
      void main() {
        float edge = 1.-smoothstep(.08,.5,length(gl_PointCoord-.5));
        gl_FragColor = vec4(1.,.79,.44,light*edge);
      }`,
  })
  const grains = new Points(geometry,material)
  grains.visible = false
  return grains
}
