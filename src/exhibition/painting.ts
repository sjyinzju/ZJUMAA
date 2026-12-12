import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, Group,
  LatheGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Texture,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const spoolFinish = new MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.16 })
const silk = new Color(0x52695c), gold = new Color(0xe1bd7d), walnut = new Color(0x483029)
const height = 1.6, top = height / 2 + 0.122, bottom = -height / 2 - 0.078
const border = 0.043, tip = 0.038
const columns = 8, rows = 38
let mounting: MeshStandardMaterial

function mountingSilk() {
  if (mounting) return mounting
  const tile = document.createElement('canvas')
  const size = 128
  tile.width = tile.height = size
  const ctx = tile.getContext('2d')!
  const pixels = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = 4 * (size * y + x)
      const thread = 204 + 22 * Math.cos(Math.PI * x / 2) + 16 * Math.cos(Math.PI * y)
      pixels.data.fill(thread, n, n + 3)
      pixels.data[n + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  // One damask repeat, sampled in metres so the flowers keep their scale on narrow scrolls.
  ctx.strokeStyle = 'rgba(255,244,204,.84)'
  ctx.lineWidth = 4
  for (const [x, y] of [[64, 64], [0, 0], [0, 128], [128, 0], [128, 128]]) {
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
      ctx.moveTo(0, -64)
      ctx.lineTo(64, 0)
      ctx.moveTo(0, -5)
      ctx.bezierCurveTo(-30, -31, -4, -32, 0, -47)
      ctx.bezierCurveTo(4, -32, 30, -31, 0, -5)
      ctx.rotate(Math.PI / 2)
    }
    ctx.stroke()
    ctx.restore()
  }
  const weave = new CanvasTexture(tile)
  weave.wrapS = weave.wrapT = RepeatWrapping
  mounting = new MeshStandardMaterial({
    vertexColors: true, roughness: 0.8, map: weave, bumpMap: weave, bumpScale: 0.00045,
  })
  return mounting
}

// Tension from the weight bar flattens the ends, while the unrolled middle hangs slightly forward.
function bow(geometry: BufferGeometry) {
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i)
    const free = Math.sin(Math.PI * (y - bottom) / (top - bottom))
    const z = free * (0.009 * Math.cos(3.8 * y) + 0.002 * Math.sin(8.1 * y + 2 * x) + x * x * 0.015)
    p.setZ(i, p.getZ(i) + z)
  }
  geometry.computeVertexNormals()
  return geometry
}

// Keep the inner grid coincident with the scan. Concentrate the other rows at the silk seams.
function surround(width: number) {
  const lining = new Color(0xe3d4b3), piping = new Color(0x414237)
  const selvedge = new Color(0x978765)
  const bands: [number, Color][] = [
    [0, piping], [0.0015, piping], [0.002, lining], [0.009, lining],
    [0.01, piping], [0.013, gold], [0.015, silk],
    [border - 0.006, silk], [border - 0.004, selvedge], [border, piping],
  ]
  const edge = bands.length - 1
  const nx = columns + 2 * edge, ny = rows + 2 * edge
  const cloth = new BoxGeometry(nx, ny, 0.0016, nx, ny, 1)
  const { position, uv } = cloth.attributes
  const colors = new BufferAttribute(new Float32Array(3 * position.count), 3)
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i), v = position.getY(i)
    const col = Math.max(0, Math.abs(u) - columns / 2), row = Math.max(0, Math.abs(v) - rows / 2)
    const x = col ? Math.sign(u) * (width / 2 + bands[col][0]) : width * u / columns
    const gap = bands[row][0] > border / 2 ? (v > 0 ? top : -bottom) - height / 2 - border : 0
    const y = row ? Math.sign(v) * (height / 2 + gap + bands[row][0]) : height * v / rows
    position.setXY(i, x, y)
    uv.setXY(i, x / 0.055, y / 0.055)
    const color = bands[Math.max(col, row)][1]
    colors.setXYZ(i, color.r, color.g, color.b)
  }
  cloth.setAttribute('color', colors)
  return new Mesh(bow(cloth), mountingSilk())
}

function tint(geometry: BufferGeometry, ...palette: Color[]) {
  const colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length / 3; i++) palette[i % palette.length].toArray(colors, i * 3)
  return geometry.setAttribute('color', new BufferAttribute(colors, 3))
}

function roller(halfWidth: number, y: number, lower: boolean) {
  const radius = lower ? 0.023 : 0.011
  const end = lower ? tip : 0.014
  const rim = new Color(0x785036)
  const profile: [number, number, Color][] = [
    [0, 1, walnut], [0.59, 1, walnut], [0.72, 0.98, rim], [0.84, 0.91, walnut],
    [0.86, 0.82, walnut], [0.84, 0.79, gold], [0.83, 0.72, gold], [0.74, 0.69, walnut],
    [0.65, 0.57, walnut], [0.63, 0.32, rim], [0.72, 0.23, walnut],
    [0.87, 0.21, gold], [0.87, 0.13, gold], [0.81, 0.1, walnut], [0.81, 0, walnut],
    [0.96, 0, rim], [1, -0.03, silk], [1, -0.1, silk],
  ]
  const path = profile.map(([r, x]) => new Vector2(radius * r, -halfWidth - end * x))
  path.push(...path.slice().reverse().map(({ x, y }) => new Vector2(x, -y)))
  const geometry = new LatheGeometry(path, lower ? 24 : 16)
  const colors = profile.map(([, , color]) => color)
  tint(geometry, ...colors, ...colors.reverse())
  return geometry.rotateZ(Math.PI / 2).translate(0, y, -radius)
}

function hardware(halfWidth: number) {
  const rings = halfWidth * 0.72, posts = (halfWidth + tip) / 2
  const parts: BufferGeometry[] = [roller(halfWidth, top, false), roller(halfWidth, bottom, true)]
  for (const side of [-1, 1]) {
    const eye = new TorusGeometry(0.008, 0.0022, 6, 16)
    parts.push(tint(eye.translate(side * rings, top + 0.015, -0.011), gold))
    const loop = new TorusGeometry(0.009, 0.0021, 6, 16).rotateY(1.08)
    parts.push(tint(loop.translate(side * posts, top + 0.035, -0.055), gold))
  }
  const cord = new CatmullRomCurve3([
    new Vector3(-rings, top + 0.021, -0.011), new Vector3(-posts, top + 0.043, -0.055),
    new Vector3(0, top + 0.036, -0.055), new Vector3(posts, top + 0.043, -0.055),
    new Vector3(rings, top + 0.021, -0.011),
  ])
  parts.push(tint(new TubeGeometry(cord, 40, 0.0024, 8), new Color(0xb08a56)))
  return new Mesh(mergeGeometries(parts), spoolFinish)
}

function setScan(material: MeshStandardMaterial, image: Texture, anisotropy: number) {
  image.colorSpace = SRGBColorSpace
  image.anisotropy = Math.min(8, anisotropy)
  material.map = material.emissiveMap = image
}

export function upgradePainting(group: Group, image: Texture<HTMLImageElement>, anisotropy: number) {
  const face = group.getObjectByName('Picture surface') as Mesh<PlaneGeometry, MeshStandardMaterial>
  const previous = face.material.map
  if (previous === image) return
  const prior = previous?.image as HTMLImageElement | undefined
  if (prior) {
    // Thumbnail widths are rounded to a whole pixel. Restore the native aspect at full resolution.
    group.scale.x *= (image.image.width / image.image.height) / (prior.width / prior.height)
  }
  setScan(face.material, image, anisotropy)
  previous?.dispose()
}

export function makePainting(image: Texture<HTMLImageElement>, anisotropy: number) {
  const width = height * image.image.width / image.image.height
  // The original scan supplies the paper or silk grain as well as the ink and seals.
  const painted = new MeshStandardMaterial({
    color: 0x737373, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.76,
    toneMapped: false, envMapIntensity: 0.15,
  })
  setScan(painted, image, anisotropy)
  const face = new Mesh(bow(new PlaneGeometry(width, height, columns, rows).translate(0, 0, 0.0014)), painted)
  face.name = 'Picture surface'
  const scroll = new Group()
  scroll.add(surround(width), face, hardware(width / 2 + border))
  return scroll
}
