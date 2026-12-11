import { z } from 'zod'

export class HttpError extends Error {
  statusCode: number
  code: string | undefined

  constructor(statusCode: number, message: string, code?: string) {
    super(message)
    this.statusCode = statusCode
    this.code = code
  }
}

export const label = (max: number) => z.string().trim().min(1).max(max)
  .transform((text) => text.normalize('NFKC'))
export const id = z.string().regex(/^[1-9]\d{0,17}$/)
export const memberUid = z.string().regex(/^1\d{5}$/)
export const password = z.string().min(8).max(128)
export const duplicate = (error: unknown) => (error as { code?: string } | null)?.code === '23505'
