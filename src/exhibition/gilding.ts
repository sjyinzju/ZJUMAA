import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, PlaneGeometry, Points, ShaderMaterial, Vector3,
  type Object3D } from 'three'

const stroke = new PlaneGeometry(1,1,256,1)

// Register the grains to the light model once. Both detail levels share its
// pivot, so the sweep also follows a hand-turned object on its way back.
export function gilding(model: Object3D, size: Vector3) {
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
  const sweep = {
    uniforms: { size:{ value:size }, phase:{ value:0 }, ratio:{ value:1 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  }
  const material = new ShaderMaterial({
    ...sweep,
    vertexShader: `uniform vec3 size; uniform float phase, ratio;
      varying float light;
      void main() {
        float seed = fract(sin(float(gl_VertexID)*43.17)*4981.5);
        float span = max(size.x,size.y);
        float release = 1.-phase;
        float wave = position.y/span*4.5+release*4.;
        float angle = release*(3.6+seed*1.5);
        vec3 p = position;
        p.xz = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
        p += span*release*vec3(.45*cos(wave)+.28*(seed-.5),.67*(seed-.32),.37*sin(wave+seed));
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        light = sin(phase*3.14159)*(.33+.67*pow(seed,3.));
        gl_PointSize = ratio*(1.3+2.3*seed+6.*pow(seed,18.));
      }`,
    fragmentShader: `varying float light;
      void main() {
        float d = length(gl_PointCoord-.5);
        gl_FragColor = vec4(1.,.74,.33,light*(exp(-42.*d*d)+.21*exp(-10.*d*d)));
      }`,
  })
  const grains = new Points(geometry,material)
  // A tapered brushstroke curls around the silhouette in object space. The
  // depth buffer hides its far side, even while the user is rotating the work.
  const ribbon = new Mesh(stroke, new ShaderMaterial({
    ...sweep, side: DoubleSide, forceSinglePass: true,
    vertexShader: `uniform vec3 size; uniform float phase;
      varying vec2 along;
      void main(){
        float t=uv.x;
        float a=t*11.8+phase*7.4;
        float flutter=sin(3.9*a+t*5.);
        float span=max(size.x,size.y);
        float radius=.61+.19*(1.-phase)+.035*sin(3.*a);
        vec3 p=vec3(cos(a)*(size.x+.11*span)*radius,
          (t-.5)*size.y*1.35+span*(.12*sin(a+.4)+.06*sin(a*1.74)),
          sin(a)*max(size.z,.54*size.x)*radius);
        p.y+=span*position.y*(.095+.036*flutter)*sin(3.14159*t);
        along=vec2(t,position.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `uniform float phase; varying vec2 along;
      void main(){
        float t=along.x;
        float flow=sin(phase*3.14159)*sin(t*3.14159);
        float y=along.y+.045*sin(44.*t);
        float pen=exp(-y*y*26.);
        float width=max(.009,.65*fwidth(y));
        float thread=1.-smoothstep(.012,.012+width,abs(y));
        float strands=.52+.48*sin(171.*y+sin(t*78.)*1.8);
        float trim=abs(y-.23*sin(16.*t));
        float ink=pen*(.19+.23*strands)+.87*thread+.49*(1.-smoothstep(.003,width,trim));
        gl_FragColor=vec4(1.,.66+.24*thread,.28+.31*thread,ink*flow*flow);
      }`,
  }))
  ribbon.frustumCulled = false
  grains.add(ribbon)
  grains.visible = false
  return grains
}
