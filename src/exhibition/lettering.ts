import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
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
import { exhibits } from './copy'
import { idle } from './idle'
import { stackedView } from './route'

const fontFamily = getComputedStyle(document.documentElement).fontFamily

// Both passes use the same release field in CSS pixels. Reversing the scroll
// reconstructs the same strokes, even after skipping over a whole chapter.
const releaseField = `
float grain(vec2 p) { return fract(sin(dot(floor(p/2.), vec2(12.9898,78.233))) * 4375.5453); }
float release(vec2 p, vec2 size) {
  return .08 + .34 * p.x/size.x + .16 * p.y/size.y
    + .10 * sin(p.y*.055 + p.x*.014) + .22 * grain(p);
}`

type Layout = ReturnType<typeof layout>
function layout(width: number, height: number) {
  const narrow = stackedView(width,height)
  const compact = height < (narrow ? 735 : 630)
  const left = Math.round(width * (narrow ? 0.076 : 0.073))
  const top = Math.round(height * (narrow ? 0.054 : compact ? 0.21 : 0.29))
  const block = Math.floor(narrow ? width - left * 2 : Math.min(width * (compact ? 0.37 : 0.33), 490))
  const title = Math.min(narrow ? 31 : 48, Math.round(width * (narrow ? 0.076 : 0.033)), height * .06)
  const body = narrow
    ? Math.max(14, Math.min(compact ? 15 : 18, width * 0.041))
    : Math.min(Math.max(14, height * .026),Math.max(15, Math.min(24, width * 0.015)))
  const leading = Math.round(body * (compact ? 1.56 : narrow ? 1.72 : 1.94))
  return { left, top, block, title, body, leading, narrow, compact }
}

function drawExhibit(index: number, size: Layout, dpr: number) {
  const { block, title, body, leading, narrow } = size
  const el = document.createElement('canvas')
  const ctx = el.getContext('2d', { willReadFrequently: true })!
  function font(weight: number, px: number, spacing: number) {
    ctx.font = `${weight} ${px}px ${fontFamily}`
    ctx.letterSpacing = `${spacing}px`
    ctx.textBaseline = 'top'
  }
  font(400, body, body * 0.045)
  const lines: string[] = []
  const { name, text } = exhibits[index]
  let line = ''
  for (const c of text) {
    if (line && ctx.measureText(line + c).width > block - body && !'，。；、：」'.includes(c)) {
      lines.push(line)
      line = ''
    }
    line += c
  }
  lines.push(line)
  const bodyY = title + (size.compact ? 16 : narrow ? 20 : 34)
  const height = bodyY + lines.length * leading + 5
  el.width = Math.ceil(block * dpr)
  el.height = Math.ceil(height * dpr)
  ctx.scale(dpr, dpr)
  ctx.fillStyle = '#fff7e8'
  font(700, title, title * 0.045)
  const fit = Math.min(1, (block - 2) / ctx.measureText(name).width)
  if (fit < 1) font(700, Math.floor(title * fit), title * 0.035)
  ctx.fillText(name, 0, 0)
  ctx.fillStyle = '#ddbf84'
  ctx.fillRect(0,title+(bodyY-title)*.43,Math.round(title*1.32),1.4)
  ctx.fillStyle = '#fff7e8'
  font(400, body, body * 0.045)
  lines.forEach((row, i) => ctx.fillText(row, 0, bodyY + i * leading))
  return { ctx, width: block, height, left: size.left, top: size.top, narrow }
}

// Rasterize only the marked glyphs and rules. The HTML remains the interactive layer.
function drawPortal(overlay: HTMLElement, dpr: number, narrow: boolean) {
  const range = document.createRange()
  const runs = Array.from(overlay.querySelectorAll<HTMLElement>('[data-dissolve-ink]'), (element) => {
    const style = getComputedStyle(element)
    const underline = element.dataset.dissolveInk === 'underline'
    const text = underline ? '' : element.textContent?.trim() ?? ''
    range.selectNodeContents(element)
    const rect = text ? range.getBoundingClientRect() : element.getBoundingClientRect()
    return {
      text,
      rect,
      color: underline ? style.borderBottomColor : text ? style.color : style.backgroundColor,
      font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      spacing: style.letterSpacing === 'normal' ? '0px' : style.letterSpacing,
      rule: underline ? parseFloat(style.borderBottomWidth) : 0,
    }
  })
  const left = Math.floor(Math.min(...runs.map(({ rect }) => rect.left))) - 1
  const top = Math.floor(Math.min(...runs.map(({ rect }) => rect.top))) - 1
  const width = Math.ceil(Math.max(...runs.map(({ rect }) => rect.right))) - left + 1
  const height = Math.ceil(Math.max(...runs.map(({ rect }) => rect.bottom))) - top + 1
  const el = document.createElement('canvas')
  el.width = Math.ceil(width * dpr)
  el.height = Math.ceil(height * dpr)
  const ctx = el.getContext('2d', { willReadFrequently: true })!
  ctx.scale(dpr, dpr)
  for (const { text, rect, color, font, spacing, rule } of runs) {
    const x = rect.left - left
    ctx.fillStyle = color
    if (text) {
      ctx.font = font
      ctx.letterSpacing = spacing
      const metrics = ctx.measureText(text)
      const baseline = rect.top + (rect.height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
      ctx.fillText(text, x, baseline - top)
    } else {
      ctx.fillRect(x, (rule ? rect.bottom - rule : rect.top) - top, rect.width, rule || rect.height)
    }
  }
  return { ctx, width, height, left, top, narrow }
}

function makeBlock(raster: ReturnType<typeof drawExhibit>, dpr: number, seed: number) {
  const { ctx, width, height, left, top, narrow } = raster
  const el = ctx.canvas
  const texture = new CanvasTexture(el)
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  const pixels = ctx.getImageData(0, 0, el.width, el.height).data
  const positions: number[] = []
  const seeds: number[] = []
  let state = 2026 + seed
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  // Reservoir sampling keeps fine characters represented across the full block.
  const limit = narrow ? 2100 : 3500
  let samples = 0
  const step = Math.max(1, Math.round(dpr * 1.6))
  for (let y = 0; y < el.height; y += step) {
    for (let x = 0; x < el.width; x += step) {
      if (pixels[(y * el.width + x) * 4 + 3] < 95) continue
      const slot = samples < limit ? samples : Math.floor(random() * (samples + 1))
      samples++
      if (slot >= limit) continue
      positions[3 * slot] = x / dpr
      positions[3 * slot + 1] = -y / dpr
      positions[3 * slot + 2] = 0
      seeds[slot] = random()
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('seed', new BufferAttribute(new Float32Array(seeds), 1))
  return { texture, geometry, width, height, left, top }
}

type TextSource = number | HTMLElement

export class Lettering {
  private scene = new Scene()
  private camera = new OrthographicCamera(0, 1, 0, -1, 0.1, 3)
  private blocks = new Map<TextSource, ReturnType<typeof makeBlock>>()
  private ready = false
  private width = 0
  private height = 0
  private ratio = 1
  private generation = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private portalInk = new Color('#594d3d').convertLinearToSRGB()
  private exhibitInk = new Color('#e5d8b9').convertLinearToSRGB()
  private uniforms = {
    mask: { value: null as CanvasTexture | null },
    size: { value: new Vector2() },
    reveal: { value: 1 },
    dust: { value: 0 },
    ratio: { value: 1 },
    drift: { value: 1 },
    opacity: { value: 1 },
    ink: { value: this.exhibitInk },
  }
  private plane = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: this.uniforms,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv; uniform sampler2D mask; uniform vec2 size; uniform float reveal,dust,opacity;
    ${releaseField}
    void main(){
      vec4 ink=texture2D(mask,vUv);
      vec2 p=vec2(vUv.x,1.-vUv.y)*size;
      float show=1.-smoothstep(reveal*1.12-.115,reveal*1.12,p.y/size.y);
      float fade=1.-smoothstep(release(p,size)-.045,release(p,size)+.045,dust);
      gl_FragColor=vec4(ink.rgb,ink.a*show*fade*opacity);
    }`,
  }))
  private points = new Points(new BufferGeometry(), new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: this.uniforms,
    vertexShader: `attribute float seed; uniform float dust,ratio,drift; uniform vec2 size; varying float alpha,plume;
    ${releaseField}
    void main(){
      float start=release(vec2(position.x,-position.y),size);
      float t=clamp((dust-start)/max(.35,1.-start),0.,1.);
      float wave=seed*6.283, band=position.y*.025+position.x*.008;
      vec3 p=position;
      p.x+=drift*(t*(65.+105.*seed)+t*t*48.+t*18.*sin(band+wave*.4+t*6.));
      p.y+=drift*t*(23.+70.*seed+27.*sin(band-t*5.)+17.*cos(wave+t*7.));
      plume=smoothstep(.74,.90,seed);
      alpha=smoothstep(-.024,.042,dust-start)*(1.-smoothstep(.42,1.,t))*mix(.94,.19,plume);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      gl_PointSize=ratio*mix(1.4+2.1*seed,6.+11.*t,plume)*(1.-.16*t);
    }`,
    fragmentShader: `uniform vec3 ink; varying float alpha,plume; void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(ink,alpha*(1.-smoothstep(mix(.16,.0,plume),.5,r)));}`,
  }))

  constructor(private renderer: WebGLRenderer, private overlays: HTMLElement[], wake: () => void) {
    this.camera.position.z = 1
    this.points.frustumCulled = this.plane.frustumCulled = false
    this.points.renderOrder = 2
    this.scene.add(this.plane, this.points)
    void idle().then(() => renderer.compileAsync(this.scene, this.camera))
    Promise.all([
      document.fonts.load('700 20px Museum', '浙江大学战国雁形尊'),
      document.fonts.load('400 20px Museum', '走进历史青铜书画'),
    ]).then(() => {
      this.ready = true
      wake()
      void this.prepare()
    })
  }
  resize(w: number, h: number, dpr: number) {
    if (w === this.width && h === this.height && dpr === this.ratio) return
    this.width = w
    this.height = h
    this.ratio = dpr
    this.camera.right = w
    this.camera.bottom = -h
    this.camera.updateProjectionMatrix()
    for (const { texture, geometry } of this.blocks.values()) {
      texture.dispose()
      geometry.dispose()
    }
    this.blocks.clear()
    this.generation++
    if (this.ready) void this.prepare()
  }
  private async prepare() {
    if (!this.width || !this.height) return
    const generation = this.generation
    for (const key of [...this.overlays, ...exhibits.keys()]) {
      await idle()
      if (generation !== this.generation) return
      if (typeof key !== 'number' && !key.getClientRects().length) continue
      const block = this.block(key)
      if (typeof key !== 'number') this.renderer.initTexture(block.texture)
    }
  }
  private block(index: TextSource) {
    let block = this.blocks.get(index)
    if (!block) {
      const box = layout(this.width, this.height)
      const raster = typeof index === 'number' ? drawExhibit(index, box, this.ratio) : drawPortal(index, this.ratio, box.narrow)
      const seed = typeof index === 'number' ? index : this.overlays.indexOf(index) - this.overlays.length
      block = makeBlock(raster, this.ratio, seed)
      this.blocks.set(index, block)
    }
    return block
  }
  refresh(source: HTMLElement) {
    const block = this.blocks.get(source)
    block?.texture.dispose()
    block?.geometry.dispose()
    this.blocks.delete(source)
    this.preload(source)
  }
  preload(source: HTMLElement) {
    if (!this.ready || !this.width || this.blocks.has(source)) return
    void idle().then(() => {
      if (source.getClientRects().length) this.renderer.initTexture(this.block(source).texture)
    })
  }
  render(source: TextSource, reveal: number, dust: number, opacity = 1) {
    if (reveal <= 0 || dust >= 1 || !this.ready) return false
    const { texture, geometry, width, height, left, top } = this.block(source)
    this.plane.position.set(left + width / 2, -top - height / 2, 0)
    this.plane.scale.set(width, height, 1)
    this.points.position.set(left, -top, 0)
    this.points.geometry = geometry
    this.points.visible = dust > 0
    this.uniforms.mask.value = texture
    this.uniforms.size.value.set(width, height)
    this.uniforms.reveal.value = reveal
    this.uniforms.dust.value = dust
    this.uniforms.ratio.value = this.ratio
    this.uniforms.drift.value = this.reduced.matches ? 0.12 : 1
    this.uniforms.opacity.value = opacity
    this.uniforms.ink.value = typeof source === 'number' ? this.exhibitInk : this.portalInk
    this.renderer.render(this.scene, this.camera)
    return true
  }
}
