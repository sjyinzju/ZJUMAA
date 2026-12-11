import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'

const versions: Record<string, string> = {}
for (const folder of ['models', 'paintings', 'previews']) {
  for (const filename of readdirSync('public/' + folder)) {
    const path = folder + '/' + filename
    versions[path] = createHash('sha256').update(readFileSync('public/' + path)).digest('hex').slice(0, 16)
  }
}
export default defineConfig({
  base: './',
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  define: { __EXHIBIT_VERSIONS__: JSON.stringify(versions) },
})
