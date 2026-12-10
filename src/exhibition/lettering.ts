import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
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
  const narrow = width < 700 || width / height < 0.95
  const left = Math.round(width * (narrow ? 0.076 : 0.073))
  const top = Math.round(height * (narrow ? 0.075 : 0.32))
  const block = Math.floor(narrow ? width - left * 2 : Math.min(width * 0.33, 490))
  const title = Math.min(narrow ? 31 : 48, Math.round(width * (narrow ? 0.076 : 0.033)))
  const body = narrow
    ? Math.max(15, Math.min(18, width * 0.041))
    : Math.max(17, Math.min(24, width * 0.015))
  const leading = Math.round(body * (narrow ? 1.72 : 1.94))
  return { left, top, block, title, body, leading, narrow }
}

function drawBlock(index: number, size: Layout, dpr: number) {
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
  const bodyY = title + (narrow ? 20 : 34)
  const height = bodyY + lines.length * leading + 5
  el.width = Math.ceil(block * dpr)
  el.height = Math.ceil(height * dpr)
  ctx.scale(dpr, dpr)
  ctx.fillStyle = '#fff7e8'
  font(700, title, title * 0.045)
  const fit = Math.min(1, (block - 2) / ctx.measureText(name).width)
  if (fit < 1) font(700, Math.floor(title * fit), title * 0.035)
  ctx.fillText(name, 0, 0)
  font(400, body, body * 0.045)
  lines.forEach((row, i) => ctx.fillText(row, 0, bodyY + i * leading))
  return { el, ctx, height }
}

function makeBlock(index: number, w: number, h: number, dpr: number) {
  const box = layout(w, h)
  const { el, ctx, height } = drawBlock(index, box, dpr)
  const tex = new CanvasTexture(el)
  tex.generateMipmaps = false
  tex.minFilter = LinearFilter
  const group = new Group()
  const uniforms = {
    mask: { value: tex },
    size: { value: new Vector2(box.block, height) },
    reveal: { value: 1 },
    dust: { value: 0 },
    ratio: { value: dpr },
    drift: { value: 1 },
    ink: { value: new Color('#e5d8b9').convertLinearToSRGB() },
  }
  const paper = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv; uniform sampler2D mask; uniform vec2 size; uniform float reveal,dust;
    ${releaseField}
    void main(){
      vec4 ink=texture2D(mask,vUv);
      vec2 p=vec2(vUv.x,1.-vUv.y)*size;
      float show=1.-smoothstep(reveal*1.12-.115,reveal*1.12,p.y/size.y);
      float fade=1.-smoothstep(release(p,size)-.045,release(p,size)+.045,dust);
      gl_FragColor=vec4(ink.rgb,ink.a*show*fade);
    }`,
  })
  const plane = new Mesh(new PlaneGeometry(box.block, height), paper)
  plane.position.set(box.block / 2, -height / 2, 0)
  plane.frustumCulled = false
  group.add(plane)
  const pixels = ctx.getImageData(0, 0, el.width, el.height).data
  const positions: number[] = []
  const seeds: number[] = []
  let state = 2026 + index
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  // Reservoir sampling keeps fine characters represented across the full block.
  const limit = box.narrow ? 2100 : 3500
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
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('seed', new BufferAttribute(new Float32Array(seeds), 1))
  const mist = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms,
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
  })
  const points = new Points(geo, mist)
  points.frustumCulled = false
  points.renderOrder = 2
  group.add(points)
  group.position.set(box.left, -box.top, 0)
  return {
    group,
    uniforms,
    points,
    dispose() {
      plane.geometry.dispose()
      paper.dispose()
      geo.dispose()
      mist.dispose()
      tex.dispose()
    },
  }
}

export class Lettering {
  private scene = new Scene()
  private camera = new OrthographicCamera(0, 1, 0, -1, 0.1, 3)
  private blocks = new Map<number, ReturnType<typeof makeBlock>>()
  private ready = false
  private width = 1
  private height = 1
  private ratio = 1
  private generation = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(wake: () => void) {
    this.camera.position.z = 1
    Promise.all([
      document.fonts.load('700 20px Museum', '战国雁形尊'),
      document.fonts.load('400 20px Museum', '青铜书画'),
    ]).then(() => {
      this.ready = true
      wake()
      void this.prepare()
    })
  }
  resize(w: number, h: number, dpr: number) {
    this.width = w
    this.height = h
    this.ratio = dpr
    this.camera.right = w
    this.camera.bottom = -h
    this.camera.updateProjectionMatrix()
    this.blocks.forEach((b) => b.dispose())
    this.blocks.clear()
    this.scene.clear()
    this.generation++
    if (this.ready) void this.prepare()
  }
  private async prepare() {
    const generation = this.generation
    for (let i = 0; i < exhibits.length; i++) {
      await idle()
      if (generation !== this.generation) return
      if (!this.blocks.has(i)) this.blocks.set(i, makeBlock(i, this.width, this.height, this.ratio))
    }
  }
  render(renderer: WebGLRenderer, index: number, reveal: number, dust: number) {
    if (index < 0 || reveal <= 0 || dust >= 1 || !this.ready) return
    let block = this.blocks.get(index)
    if (!block) {
      block = makeBlock(index, this.width, this.height, this.ratio)
      this.blocks.set(index, block)
    }
    this.scene.add(block.group)
    block.uniforms.reveal.value = reveal
    block.uniforms.dust.value = dust
    block.uniforms.drift.value = this.reduced.matches ? 0.12 : 1
    block.points.visible = dust > 0
    renderer.render(this.scene, this.camera)
    this.scene.remove(block.group)
  }
}
