import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageIds, publicPageIds } from './src/portal/routes.ts'

const versions: Record<string, string> = {}
for (const folder of ['models', 'paintings', 'previews']) {
  for (const filename of readdirSync('public/' + folder)) {
    const path = folder + '/' + filename
    versions[path] = createHash('sha256').update(readFileSync('public/' + path)).digest('hex').slice(0, 16)
  }
}
export default defineConfig(({ mode }) => {
  const publicOnly = mode === 'public'
  const workbench = publicOnly ? new URL(process.env.ZJUMAA_WORKBENCH_URL ?? '') : null
  if (workbench && (workbench.protocol !== 'https:' || workbench.username || workbench.password)) {
    throw new Error('ZJUMAA_WORKBENCH_URL must be a public HTTPS origin')
  }
  return {
    plugins: [{
      name: 'museum-route-entries',
      apply: 'build',
      writeBundle({ dir }) {
        if (!dir) return
        const index = join(dir, 'index.html')
        for (const id of publicOnly ? publicPageIds : pageIds) {
          const folder = join(dir, id)
          mkdirSync(folder, { recursive: true })
          copyFileSync(index, join(folder, 'index.html'))
        }
        if (publicOnly) copyFileSync(index, join(dir, '404.html'))
      },
    }],
    server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
    define: {
      __EXHIBIT_VERSIONS__: JSON.stringify(versions),
      __WORKBENCH_ORIGIN__: JSON.stringify(workbench?.origin ?? ''),
    },
  }
})
