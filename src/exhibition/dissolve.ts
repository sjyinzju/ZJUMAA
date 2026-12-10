import {
  BufferGeometry,
  CanvasTexture,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'

// The image and the grains release on the same field, as in the exhibit captions.
const releaseField = `
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898,78.233))) * 4375.5453); }
  float release(vec2 cell, vec2 v) {
    return .12 + .22*v.x + .14*v.y + .06*sin(v.x*24. + v.y*11.) + .28*grain(cell);
  }
`
const screenVertex = `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`

export class PageDissolve {
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private scene = new Scene()
  private warmed = false
  private frame = document.createElement('canvas')
  private context = this.frame.getContext('2d')!
  private field = new WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
  private fieldScene = new Scene()
  private fieldDirty = true
  private screen = new PlaneGeometry(2, 2)
  private uniforms = {
    snapshot: { value: new CanvasTexture(this.frame) },
    field: { value: this.field.texture },
    size: { value: new Vector2() },
    grid: { value: new Vector2(1, 1) },
    ratio: { value: 1 },
    progress: { value: 0 },
  }
  private paper = new Mesh(this.screen, new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: this.uniforms,
    vertexShader: screenVertex,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D snapshot,field;
      uniform float progress;
      void main(){
        float release=texture2D(field,vUv).r;
        float alpha=1.-smoothstep(-.024,.055,progress-release);
        if(alpha<=0.) discard;
        vec4 ink=texture2D(snapshot,vUv);
        gl_FragColor=vec4(ink.rgb,ink.a*alpha);
      }
    `,
  }))
  private dust = new Points(new BufferGeometry(), new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: this.uniforms,
    vertexShader: `
      uniform sampler2D snapshot,field;
      uniform vec2 size,grid;
      uniform float ratio,progress;
      varying vec4 ink;
      varying float plume;
      void main(){
        float id=float(gl_VertexID);
        vec2 cell=vec2(mod(id,grid.x),floor(id/grid.x));
        vec2 uv=(cell+.5)/grid;
        vec2 p=uv*size;
        uv.y=1.-uv.y;
        vec2 phase=texture2D(field,uv).rg;
        float start=phase.r;
        float t=clamp((progress-start)/(1.-start),0.,1.);
        float fade=smoothstep(-.012,.048,progress-start)*(1.-smoothstep(.39,1.,t));
        if(fade<=0.) {
          gl_Position=vec4(2.,2.,0.,1.);
          gl_PointSize=1.;
          return;
        }
        float seed=phase.g, band=p.x*.011+p.y*.016;
        ink=texture2D(snapshot,uv);
        plume=smoothstep(.82,.98,seed);
        ink.a*=fade*mix(.94,.24,plume);
        p.x+=t*(26.+134.*seed+72.*t+16.*sin(band+t*8.));
        p.y-=t*(18.+86.*seed+24.*cos(band-t*6.));
        gl_Position=vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0.,1.);
        gl_PointSize=ratio*mix(1.7+2.2*seed,5.+8.*t,plume)*(1.-.35*t);
      }
    `,
    fragmentShader: `
      varying vec4 ink;
      varying float plume;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(ink.rgb,ink.a*(1.-smoothstep(mix(.23,0.,plume),.5,r)));
      }
    `,
  }))

  constructor() {
    const fillField = new Mesh(this.screen, new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { grid: this.uniforms.grid },
      vertexShader: screenVertex,
      fragmentShader: `varying vec2 vUv; uniform vec2 grid;
        ${releaseField}
        void main(){
          vec2 cell=floor(vec2(vUv.x,1.-vUv.y)*grid);
          gl_FragColor=vec4(release(cell,(cell+.5)/grid),grain(cell+31.),0.,1.);
        }`,
    }))
    fillField.frustumCulled = false
    this.fieldScene.add(fillField)
    this.paper.frustumCulled = this.dust.frustumCulled = false
    this.dust.renderOrder = 1
    this.scene.add(this.paper, this.dust)
  }

  resize(width: number, height: number, dpr: number) {
    const spacing = Math.max(5, Math.sqrt(width * height / 63000))
    const cols = Math.ceil(width / spacing), rows = Math.ceil(height / spacing)
    const ratio = Math.min(dpr, 1920 / Math.max(width, height))
    this.frame.width = Math.max(1, Math.round(width * ratio))
    this.frame.height = Math.max(1, Math.round(height * ratio))
    this.uniforms.snapshot.value.dispose()
    const texture = new CanvasTexture(this.frame)
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    this.uniforms.snapshot.value = texture
    if (cols !== this.field.width || rows !== this.field.height) {
      this.field.setSize(cols, rows)
      this.fieldDirty = true
    }
    this.uniforms.size.value.set(width, height)
    this.uniforms.grid.value.set(cols, rows)
    this.uniforms.ratio.value = dpr
    this.dust.geometry.setDrawRange(0, cols * rows)
  }

  warm(renderer: WebGLRenderer) {
    renderer.initTexture(this.uniforms.snapshot.value)
    this.prepareField(renderer)
    if (!this.warmed) {
      this.warmed = true
      void renderer.compileAsync(this.scene, this.camera)
    }
  }

  private prepareField(renderer: WebGLRenderer) {
    if (!this.fieldDirty) return
    // One texel per tile caches the same release and seed for the mask and its grains.
    renderer.setRenderTarget(this.field)
    renderer.render(this.fieldScene, this.camera)
    renderer.setRenderTarget(null)
    this.fieldDirty = false
  }

  capture(renderer: WebGLRenderer, poster?: HTMLImageElement) {
    this.prepareField(renderer)
    // Keep the display colors and reuse the same surface and texture on return visits.
    const { width, height } = this.frame
    this.context.globalCompositeOperation = 'copy'
    if (poster?.naturalWidth) {
      const scale = Math.max(width / poster.naturalWidth, height / poster.naturalHeight)
      const w = poster.naturalWidth * scale, h = poster.naturalHeight * scale
      this.context.drawImage(poster, (width - w) / 2, (height - h) / 2, w, h)
      this.context.globalCompositeOperation = 'source-over'
    }
    this.context.drawImage(renderer.domElement, 0, 0, width, height)
    this.uniforms.snapshot.value.needsUpdate = true
  }

  render(renderer: WebGLRenderer, progress: number) {
    this.uniforms.progress.value = progress
    // By .9 the background tiles have all released. Only the drifting grains are left.
    this.paper.visible = progress < .9
    renderer.clearColor()
    renderer.render(this.scene, this.camera)
  }
}
