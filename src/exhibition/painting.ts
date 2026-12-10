import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Group,
  LatheGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace,
  Vector2, type Texture,
} from 'three'

const spoolFinish = new MeshStandardMaterial({ vertexColors: true, roughness: 0.73 })
let mounting: MeshStandardMaterial

function mountingSilk() {
  if (mounting) return mounting
  const tile = document.createElement('canvas')
  tile.width = tile.height = 32
  const ctx = tile.getContext('2d')!
  const pixels = ctx.createImageData(32, 32)
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = 4 * (32 * y + x)
      const thread = 128 + 24 * Math.cos(Math.PI * x / 2) + 18 * Math.cos(Math.PI * y)
      pixels.data.fill(thread, n, n + 3)
      pixels.data[n + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const weave = new CanvasTexture(tile)
  weave.wrapS = weave.wrapT = RepeatWrapping
  weave.repeat.set(34, 78)
  mounting = new MeshStandardMaterial({ color: 0xc4af87, roughness: 0.94, bumpMap: weave, bumpScale: 0.00038 })
  return mounting
}

// Tension from the weight bar flattens the ends, while the unrolled middle hangs slightly forward.
function bow(geometry: BufferGeometry, yOffset: number, top: number, bottom: number, zOffset = 0) {
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + yOffset
    const free = Math.sin(Math.PI * (y - bottom) / (top - bottom))
    const z = free * (0.009 * Math.cos(3.8 * y) + 0.002 * Math.sin(8.1 * y + 2 * x) + x * x * 0.015)
    p.setXYZ(i, x, y, p.getZ(i) + z + zOffset)
  }
  geometry.computeVertexNormals()
  return geometry
}

// Turn the rollers around their own axis. Only the short stepped wooden ends show beyond the silk.
function roller(halfWidth: number, y: number, lower: boolean) {
  const radius = lower ? 0.020 : 0.010
  const end = lower ? 0.031 : 0.012
  const body = new Color(0xbda780), wood = new Color(0x4b3527), rim = new Color(0x62442f)
  const profile: [number, number, Color][] = [
    [0, -halfWidth - end, wood],
    [radius * 0.68, -halfWidth - end, wood],
    [radius * 0.82, -halfWidth - end + 0.002, rim],
    [radius * 0.82, -halfWidth - end + 0.005, wood],
    [radius * 0.65, -halfWidth - end + 0.007, wood],
    [radius * 0.65, -halfWidth, wood],
    [radius, -halfWidth, body],
  ]
  profile.push(...profile.slice().reverse().map(([r, x, c]): [number, number, Color] => [r, -x, c]))
  const geometry = new LatheGeometry(profile.map(([r, x]) => new Vector2(r, x)), 20)
  const colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length / 3; i++) profile[i % profile.length][2].toArray(colors, 3 * i)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const mesh = new Mesh(geometry, spoolFinish)
  mesh.rotation.z = Math.PI / 2
  mesh.position.set(0, y, -radius)
  return mesh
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
  const h = 1.6, w = h * image.image.width / image.image.height
  const top = h / 2 + 0.111, bottom = -h / 2 - 0.061
  const width = w + 0.058
  const backing = new BoxGeometry(width, top - bottom, 0.0016, 8, 38, 1)
  // The original scan supplies the paper or silk grain as well as the ink and seals.
  const painted = new MeshStandardMaterial({
    color: 0x737373, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.76,
    toneMapped: false, envMapIntensity: 0.15,
  })
  setScan(painted, image, anisotropy)
  const face = new Mesh(bow(new PlaneGeometry(w, h, 8, 38), 0, top, bottom, 0.0014), painted)
  face.name = 'Picture surface'
  const scroll = new Group()
  scroll.add(
    new Mesh(bow(backing, (top + bottom) / 2, top, bottom), mountingSilk()),
    face,
    roller(width / 2, top, false),
    roller(width / 2, bottom, true),
  )
  return scroll
}
