import { TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

declare const __EXHIBIT_VERSIONS__: Record<string, string>
const gltf = new GLTFLoader()
const images = new TextureLoader()

// Immutable URLs let a return visit reuse bytes even after the Pages HTTP
// freshness window. Retrying a failed decode bypasses the cached response.
async function readAsset<T>(path: string, decode: (response: Response) => Promise<T>) {
  const url = import.meta.env.BASE_URL + path + '?v=' + __EXHIBIT_VERSIONS__[path]
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { cache: attempt ? 'reload' : import.meta.env.DEV ? 'no-cache' : 'force-cache' })
      if (!response.ok) throw new Error(`${response.status} ${path}`)
      return await decode(response)
    } catch (error) {
      if (attempt >= 2) throw error
      await new Promise(resolve => setTimeout(resolve, attempt ? 1800 : 500))
    }
  }
}

export function loadModel(path: string) {
  return readAsset(path, async response => (await gltf.parseAsync(await response.arrayBuffer(), '')).scene)
}

export function loadImage(path: string) {
  return readAsset(path, async response => {
    const url = URL.createObjectURL(await response.blob())
    try {
      return await images.loadAsync(url)
    } finally {
      URL.revokeObjectURL(url)
    }
  })
}
