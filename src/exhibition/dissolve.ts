import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
} from 'three'

// The image and the grains release on the same field, as in the exhibit captions.
const releaseField = `
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898,78.233))) * 4375.5453); }
  float release(vec2 cell, vec2 v) {
    return .12 + .22*v.x + .14*v.y + .06*sin(v.x*24. + v.y*11.) + .28*grain(cell);
  }
`

function drawOverlay(ctx: CanvasRenderingContext2D, overlay: HTMLElement, viewport: DOMRect) {
  const range = document.createRange()
  for (const element of overlay.querySelectorAll<HTMLElement>('[data-dissolve-ink]')) {
    const style = getComputedStyle(element)
    if (style.visibility !== 'visible' || !element.getClientRects().length) continue
    let opacity = Number(style.opacity)
    for (let parent = element.parentElement; parent && overlay.contains(parent); parent = parent.parentElement) {
      opacity *= Number(getComputedStyle(parent).opacity)
    }
    if (opacity === 0) continue
    ctx.globalAlpha = opacity
    const text = element.textContent?.trim()
    if (text) {
      range.selectNodeContents(element)
      const rect = range.getBoundingClientRect()
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
      ctx.fillStyle = style.color
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } = ctx.measureText(text)
      const baseline = rect.top + (rect.height + fontBoundingBoxAscent - fontBoundingBoxDescent) / 2
      ctx.fillText(text, rect.left - viewport.left, baseline - viewport.top)
    } else {
      const rect = element.getBoundingClientRect()
      ctx.fillStyle = style.backgroundColor
      ctx.fillRect(rect.left - viewport.left, rect.top - viewport.top, rect.width, rect.height)
    }
  }
}

export class PageDissolve {
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private scene = new Scene()
  private progress = { value: 0 }
  private texture?: CanvasTexture

  capture(renderer: WebGLRenderer, overlay: HTMLElement, poster?: HTMLImageElement) {
    const viewport = renderer.domElement.getBoundingClientRect()
    const { width, height } = viewport
    if (!width || !height) return false
    const snapshot = document.createElement('canvas')
    const ctx = snapshot.getContext('2d')
    if (!ctx) return false
    const dpr = renderer.getPixelRatio()
    const resolution = Math.min(dpr, 1920 / Math.max(width, height))
    snapshot.width = Math.max(1, Math.round(width * resolution))
    snapshot.height = Math.max(1, Math.round(height * resolution))
    ctx.scale(snapshot.width / width, snapshot.height / height)
    if (poster?.naturalWidth) {
      const cover = Math.max(width / poster.naturalWidth, height / poster.naturalHeight)
      const w = poster.naturalWidth * cover, h = poster.naturalHeight * cover
      ctx.drawImage(poster, (width - w) / 2, (height - h) / 2, w, h)
    }
    // The browser clears the WebGL drawing buffer after presenting this frame.
    ctx.drawImage(renderer.domElement, 0, 0, width, height)
    drawOverlay(ctx, overlay, viewport)
    this.texture = new CanvasTexture(snapshot)
    this.texture.generateMipmaps = false
    this.texture.minFilter = LinearFilter

    const spacing = Math.max(5, Math.sqrt(width * height / 63000))
    const cols = Math.ceil(width / spacing), rows = Math.ceil(height / spacing)
    const step = new Vector2(width / cols, height / rows)
    const uniforms = {
      snapshot: { value: this.texture }, size: { value: new Vector2(width, height) },
      stepSize: { value: step }, ratio: { value: dpr }, progress: this.progress,
    }
    const paper = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D snapshot;
        uniform vec2 size,stepSize;
        uniform float progress;
        ${releaseField}
        void main(){
          vec2 p=vec2(vUv.x,1.-vUv.y)*size;
          vec2 cell=floor(p/stepSize);
          vec2 uv=(cell+.5)*stepSize/size;
          float alpha=1.-smoothstep(-.024,.055,progress-release(cell,uv));
          if(alpha<=0.) discard;
          vec4 ink=texture2D(snapshot,vUv);
          gl_FragColor=vec4(ink.rgb,ink.a*alpha);
        }
      `,
    }))
    const positions = new Float32Array(cols * rows * 3)
    let index = 0
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        positions[index] = x
        positions[index + 1] = y
        index += 3
      }
    }
    const grains = new BufferGeometry()
    grains.setAttribute('position', new BufferAttribute(positions, 3))
    const dust = new Points(grains, new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms,
      vertexShader: `
        uniform sampler2D snapshot;
        uniform vec2 size,stepSize;
        uniform float ratio,progress;
        varying vec4 ink;
        varying float plume;
        ${releaseField}
        void main(){
          vec2 cell=position.xy;
          vec2 p=(cell+.5)*stepSize, uv=p/size;
          float seed=grain(cell+31.), band=p.x*.011+p.y*.016;
          float start=release(cell,uv);
          float t=clamp((progress-start)/(1.-start),0.,1.);
          ink=texture2D(snapshot,vec2(uv.x,1.-uv.y));
          plume=smoothstep(.82,.98,seed);
          ink.a*=smoothstep(-.012,.048,progress-start)*(1.-smoothstep(.39,1.,t))*mix(.94,.24,plume);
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
    paper.frustumCulled = dust.frustumCulled = false
    dust.renderOrder = 1
    this.scene.add(paper, dust)
    return true
  }

  render(renderer: WebGLRenderer, progress: number) {
    this.progress.value = progress
    renderer.clear()
    renderer.render(this.scene, this.camera)
  }

  dispose() {
    for (const layer of this.scene.children as (Mesh<PlaneGeometry, ShaderMaterial> | Points<BufferGeometry, ShaderMaterial>)[]) {
      layer.geometry.dispose()
      layer.material.dispose()
    }
    this.scene.clear()
    this.texture?.dispose()
  }
}
