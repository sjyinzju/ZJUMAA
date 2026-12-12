import {
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import { stackedView } from './route'

export class Compositor {
  readonly dusk = { value: 0 }
  readonly lens = { value: 0 }
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType })
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private scene = new Scene()
  private uniforms = {
    dusk: this.dusk,
    lens: this.lens,
    background: { value: this.target.texture },
    texel: { value: new Vector2() },
    amount: { value: 0 },
    wash: { value: 0 },
    caption: { value: 0 },
    tall: { value: 0 },
    composed: { value: 0 },
  }
  constructor() {
    const shader = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      uniforms: this.uniforms,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `uniform sampler2D background;uniform vec2 texel;
        uniform float amount,wash,caption,tall,composed,dusk,lens;varying vec2 v;
        void main(){
          if(composed<.5) {
            float side=1.-smoothstep(.05,.72,v.x);
            float up=smoothstep(.05,.74,v.y);
            float opening=mix(.37*side*up+.06*up,up*.57,tall);
            float reading=mix(.94*(1.-smoothstep(.14,.53,v.x)),.68*side+.22*up,tall);
            float alpha=wash*mix(opening+dusk*.25*up*side,reading,caption);
            gl_FragColor=vec4(mix(vec3(.956,.938,.887),vec3(.018,.076,.104),dusk),alpha); return;
          }
          vec2 r=texel*amount*(8.+lens*12.);
          vec3 c=texture2D(background,v).rgb*.16;
          for(int i=0;i<12;i++){
            float a=float(i)*2.39996;
            c+=texture2D(background,v+vec2(cos(a),sin(a))*r*sqrt(float(i+1)/12.)).rgb*.07;
          }
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float side=1.-smoothstep(.14,.71,v.x);
          float up=smoothstep(.50,.99,v.y);
          // Retain the shape of the gallery in the shadows of the close-up.
          vec2 delta=(v-mix(vec2(.68,.50),vec2(.5,.38),tall))*vec2(1.,.85);
          float edge=smoothstep(.09,.8,length(delta));
          float shade=amount*(.36+.28*edge)+caption*mix(side*.29,up*.27,tall);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.032,.084,.075),shade);
          // In the detail view only a broad pool of reflected light and a hint
          // of the original room remain, leaving the full height to the object.
          vec2 d=(v-vec2(.54,.53))*vec2(texel.y/texel.x,1.);
          vec3 velvet=vec3(.011,.038,.042)+vec3(.11,.148,.122)*exp(-3.7*dot(d,d));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,velvet,.943*lens);
          float bar=amount*(1.-lens)*mix(.138,.18,tall);
          float inside=smoothstep(bar-.0015,bar+.0015,min(v.y,1.-v.y));
          gl_FragColor.rgb=mix(vec3(.027,.048,.044),gl_FragColor.rgb,inside);
        }`,
    })
    const mesh = new Mesh(new PlaneGeometry(2, 2), shader)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }
  resize(w: number, h: number, dpr: number) {
    const ratio = Math.min(dpr, 0.85)
    this.target.setSize(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)))
    this.uniforms.texel.value.set(1 / this.target.width, 1 / this.target.height)
    this.uniforms.tall.value = Number(stackedView(w,h))
  }
  render(renderer: WebGLRenderer, amount: number, wash: number, caption: number) {
    if (amount === 0 && wash === 0) return
    this.uniforms.composed.value = Number(amount > 0)
    this.uniforms.amount.value = amount
    this.uniforms.wash.value = wash
    this.uniforms.caption.value = caption
    renderer.render(this.scene, this.camera)
  }
}
