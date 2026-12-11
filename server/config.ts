import { resolve } from 'node:path'

export const publicUrl = new URL(process.env.PUBLIC_URL ?? 'http://localhost:8080')
export const origin = publicUrl.origin
export const secureCookie = origin.startsWith('https:')
export const uploads = resolve(process.env.UPLOAD_DIR ?? '.data/uploads')
export const previewOrigin = secureCookie ? undefined : process.env.DEV_ORIGIN
export const port = Number(process.env.PORT ?? 8080)
export const host = process.env.HOST ?? '127.0.0.1'
export const sessionSecret = process.env.SESSION_SECRET
export const allowRosterImport = process.env.ALLOW_ROSTER_IMPORT === undefined ? !secureCookie : process.env.ALLOW_ROSTER_IMPORT === '1'
