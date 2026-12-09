import {
  CanvasTexture, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, TextureLoader,
} from 'three'

const textureLoader = new TextureLoader()
const wood = new MeshStandardMaterial({ color: 0x44372c, roughness: 0.61 })
const silk = new MeshStandardMaterial({ color: 0xa89a7b, roughness: 0.93, side: DoubleSide })
let weave: CanvasTexture
function fabric() {
  if (weave) return weave
  const tile = document.createElement('canvas')
  tile.width = tile.height = 64
  const ctx = tile.getContext('2d')!
  const pixels = ctx.createImageData(64, 64)
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const n = (y * 64 + x) * 4
      const thread = 128 + 22 * Math.cos(Math.PI * x / 2) + 18 * Math.cos(Math.PI * y)
      pixels.data.fill(thread, n, n + 3)
      pixels.data[n + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  weave = new CanvasTexture(tile)
  weave.wrapS = weave.wrapT = RepeatWrapping
  weave.repeat.set(28, 68)
  return weave
}

// Both surfaces share a gently bowed hanging profile. The image keeps its original UVs.
function sheet(w: number, h: number, offset: number, material: MeshStandardMaterial) {
  const geometry = new PlaneGeometry(w, h, 24, 64)
  const points = geometry.attributes.position
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i)
    points.setZ(i, offset + 0.015 * Math.cos(4.4 * y) + 0.004 * Math.sin(9.3 * y + 2 * x) + x * x * 0.026)
  }
  geometry.computeVertexNormals()
  return new Mesh(geometry, material)
}

export async function loadPainting(file: string, anisotropy: number) {
  const image = await textureLoader.loadAsync(import.meta.env.BASE_URL + 'paintings/' + file + '.webp')
  image.colorSpace = SRGBColorSpace
  image.anisotropy = Math.min(8, anisotropy)
  const h = 1.6, w = h * image.image.width / image.image.height
  const group = new Group()
  // Preserve the scan's ink density. Only the paper's diffuse fraction catches gallery light.
  const paintedSilk = new MeshStandardMaterial({
    map: image, color: 0x737373, roughness: 1, bumpMap: fabric(), bumpScale: 0.00032,
    emissiveMap: image, emissive: 0xffffff, emissiveIntensity: 0.76,
    toneMapped: false, envMapIntensity: 0.15,
  })
  group.add(sheet(w + 0.052, h + 0.10, -0.004, silk), sheet(w, h, 0, paintedSilk))
  for (const end of [-1, 1]) {
    const radius = end === -1 ? 0.018 : 0.011
    const rod = new Mesh(new CylinderGeometry(radius, radius, w + 0.11, 18), wood)
    rod.rotation.z = Math.PI / 2
    rod.position.set(0, end * (h / 2 + 0.05), -0.019)
    group.add(rod)
  }
  return group
}
