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
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType })
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private scene = new Scene()
  private uniforms = {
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
        uniform float amount,wash,caption,tall,composed;varying vec2 v;
        void main(){
          if(composed<.5) {
            float side=1.-smoothstep(.05,.72,v.x);
            float up=smoothstep(.05,.74,v.y);
            float opening=mix(.37*side*up+.06*up,up*.57,tall);
            float reading=mix(.94*(1.-smoothstep(.14,.53,v.x)),.68*side+.22*up,tall);
            float alpha=wash*mix(opening,reading,caption);
            gl_FragColor=vec4(.956,.938,.887,alpha); return;
          }
          vec2 r=texel*amount*6.;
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
          float shade=amount*(.21+.29*edge)+caption*mix(side*.33,up*.38,tall);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.032,.084,.075),shade);
          float bar=amount*mix(.138,.18,tall);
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
