import { resolve } from 'node:path'

const publicUrl = new URL(process.env.PUBLIC_URL ?? 'http://localhost:8080')
export const origin = publicUrl.origin
export const secureCookie = origin.startsWith('https:')
const pagesUrl = process.env.PAGES_URL ? new URL(process.env.PAGES_URL) : undefined
export const pagesOrigin = pagesUrl?.origin
export const uploads = resolve(process.env.UPLOAD_DIR ?? '.data/uploads')
export const previewOrigin = secureCookie ? undefined : process.env.DEV_ORIGIN
export const port = Number(process.env.PORT ?? 8080)
export const host = process.env.HOST ?? '127.0.0.1'
export const sessionSecret = process.env.SESSION_SECRET
export const allowRosterImport = process.env.ALLOW_ROSTER_IMPORT === undefined ? !secureCookie : process.env.ALLOW_ROSTER_IMPORT === '1'

if (pagesUrl && (pagesUrl.protocol !== 'https:' || !secureCookie)) {
  throw new Error('PAGES_URL and PUBLIC_URL must use HTTPS when Pages is enabled')
}
