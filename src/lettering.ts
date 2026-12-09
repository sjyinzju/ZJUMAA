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
import { exhibits, introduction, invitation, museumName } from './copy'
import { idle } from './idle'

// Both passes use the same release field in CSS pixels. Reversing the scroll
// reconstructs the same strokes, even after skipping over a whole chapter.
const releaseField = `
float grain(vec2 p) { return fract(sin(dot(floor(p/2.), vec2(12.9898,78.233))) * 4375.5453); }
float release(vec2 p, vec2 size) {
  return .08 + .34 * p.x/size.x + .16 * p.y/size.y
    + .10 * sin(p.y*.055 + p.x*.014) + .22 * grain(p);
}`

type Layout = ReturnType<typeof layout>
function layout(index: number, width: number, height: number) {
  const narrow = width < 700 || width / height < 0.95
  const hero = index === 0
  const intro = index === 1
  const left = Math.round(width * (narrow ? 0.076 : 0.073))
  const top = Math.round(height * (hero ? 0.11 : narrow ? 0.075 : 0.32))
  const block = Math.floor(
    narrow ? width - left * 2 : Math.min(width * (hero ? 0.5 : 0.33), hero ? 850 : 490),
  )
  const title = hero
    ? Math.min(narrow ? 54 : 86, Math.round(width * (narrow ? 0.125 : 0.058)))
    : Math.min(narrow ? 31 : 48, Math.round(width * (narrow ? 0.076 : 0.033)))
  const body = narrow
    ? Math.max(15, Math.min(18, width * 0.041))
    : Math.max(17, Math.min(24, width * 0.015))
  const leading = Math.round(body * (narrow ? 1.72 : 1.94))
  return { left, top, block, title, body, leading, hero, intro, narrow }
}

function drawBlock(index: number, size: Layout, dpr: number) {
  const { block, title, body, leading, narrow, hero, intro } = size
  const el = document.createElement('canvas')
  const ctx = el.getContext('2d', { willReadFrequently: true })!
  function font(weight: number, px: number, spacing: number) {
    ctx.font = `${weight} ${px}px Museum`
    ctx.letterSpacing = `${spacing}px`
    ctx.textBaseline = 'top'
  }
  font(400, body, body * 0.045)
  const lines: string[] = []
  if (!hero) {
    const text = intro ? introduction : exhibits[index - 2].text
    let line = ''
    for (const c of text) {
      if (line && ctx.measureText(line + c).width > block - body && !'，。；、：」'.includes(c)) {
        lines.push(line)
        line = ''
      }
      line += c
    }
    lines.push(line)
  }
  const eyebrow = Math.round(title * 0.36)
  const headingY = eyebrow + Math.round(title * 0.35)
  const buttonY = Math.round(headingY + (narrow ? 2.25 : 1.05) * title + (narrow ? 17 : 20))
  const bodyY = intro ? 19 : title + (narrow ? 20 : 34)
  const height = hero ? buttonY + 56 : bodyY + lines.length * leading + 5
  el.width = Math.ceil(block * dpr)
  el.height = Math.ceil(height * dpr)
  ctx.scale(dpr, dpr)
  const ink = hero || intro ? '#242c29' : '#fff7e8'
  ctx.fillStyle = ink
  if (hero) {
    // The university name and the museum name form one title with two levels.
    font(700, eyebrow, eyebrow * 0.23)
    ctx.fillStyle = '#964331'
    ctx.fillRect(0, eyebrow * 0.49, narrow ? 23 : 36, 1.5)
    ctx.fillStyle = ink
    ctx.fillText(museumName.slice(0, 4), narrow ? 34 : 50, 0)
    font(700, title, title * 0.025)
    if (narrow) {
      ctx.fillText(museumName.slice(4, -3), 0, headingY)
      ctx.fillText(museumName.slice(-3), 0, headingY + title * 1.08)
    } else {
      ctx.fillText(museumName.slice(4), 0, headingY)
    }
    font(400, narrow ? 17 : 19, 2.1)
    ctx.fillText(invitation, 1, buttonY + 5)
    ctx.fillStyle = '#9b4935'
    ctx.fillRect(0, buttonY + 38, ctx.measureText(invitation).width, 1.35)
  } else {
    if (intro) {
      ctx.fillStyle = '#a4523b'
      ctx.fillRect(0, 0, 42, 2)
    } else {
      font(700, title, title * 0.045)
      ctx.fillText(exhibits[index - 2].name, 0, 0)
    }
    ctx.fillStyle = ink
    font(400, body, body * 0.045)
    lines.forEach((line, i) => ctx.fillText(line, 0, bodyY + i * leading))
  }
  return { el, ctx, height, buttonY }
}

function makeBlock(index: number, w: number, h: number, dpr: number) {
  const box = layout(index, w, h)
  const { el, ctx, height, buttonY } = drawBlock(index, box, dpr)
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
    ink: { value: new Color(index < 2 ? '#594d3d' : '#e5d8b9').convertLinearToSRGB() },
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
  const limit = box.narrow ? 1350 : 2300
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
    vertexShader: `attribute float seed; uniform float dust,ratio,drift; uniform vec2 size; varying float alpha;
    ${releaseField}
    void main(){
      float start=release(vec2(position.x,-position.y),size);
      float t=clamp((dust-start)/.29,0.,1.);
      float wave=seed*6.283;
      vec3 p=position;
      p.x+=drift*(t*(22.+54.*seed)+t*t*(13.+17.*sin(wave)));
      p.y+=drift*(t*(12.+24.*seed)+sin(t*4.+wave)*14.*t);
      alpha=smoothstep(-.035,.03,dust-start)*(1.-smoothstep(.12,.99,t))*.82;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      gl_PointSize=ratio*(.85+seed*1.25)*(1.-t*.45);
    }`,
    fragmentShader: `uniform vec3 ink; varying float alpha; void main(){gl_FragColor=vec4(ink,alpha*(1.-smoothstep(.18,.5,length(gl_PointCoord-.5))));}`,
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
    buttonY: box.top + buttonY,
    left: box.left,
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

  constructor(
    private button: HTMLButtonElement,
    wake: () => void,
  ) {
    this.camera.position.z = 1
    Promise.all([
      document.fonts.load('700 20px Museum', '浙江大学'),
      document.fonts.load('400 20px Museum', '走进历史'),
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
    for (let i = 0; i < exhibits.length + 2; i++) {
      await idle()
      if (generation !== this.generation) return
      if (!this.blocks.has(i)) this.blocks.set(i, makeBlock(i, this.width, this.height, this.ratio))
    }
  }
  render(renderer: WebGLRenderer, index: number, reveal: number, dust: number) {
    this.button.hidden = index !== 0 || dust > 0.02 || !this.ready
    if (index < 0 || reveal <= 0 || dust >= 1 || !this.ready) return
    let block = this.blocks.get(index)
    if (!block) {
      block = makeBlock(index, this.width, this.height, this.ratio)
      this.blocks.set(index, block)
    }
    if (!this.button.hidden) {
      Object.assign(this.button.style, {
        left: block.left + 'px',
        top: block.buttonY + 'px',
        width: '125px',
        height: '44px',
      })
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
