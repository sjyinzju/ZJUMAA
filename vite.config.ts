import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageIds } from './src/portal/routes.ts'

const versions: Record<string, string> = {}
for (const folder of ['models', 'paintings', 'previews']) {
  for (const filename of readdirSync('public/' + folder)) {
    const path = folder + '/' + filename
    versions[path] = createHash('sha256').update(readFileSync('public/' + path)).digest('hex').slice(0, 16)
  }
}
export default defineConfig({
  plugins: [{
    name: 'museum-route-entries',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) return
      const index = join(dir, 'index.html')
      for (const id of pageIds) {
        const folder = join(dir, id)
        mkdirSync(folder, { recursive: true })
        copyFileSync(index, join(folder, 'index.html'))
      }
    },
  }],
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  define: { __EXHIBIT_VERSIONS__: JSON.stringify(versions) },
})
