import type { Account } from '../../shared/workbench'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message) }
}

export const apiBase = new URL(import.meta.env.VITE_API_URL || '/', location.origin)
export const crossOriginApi = apiBase.origin !== location.origin
export const apiUrl = (path: string) => new URL(`api/${path}`, apiBase).href

async function request(path: string, options: RequestInit) {
  const response = await fetch(apiUrl(path), {
    ...options, credentials: crossOriginApi ? 'include' : 'same-origin',
  })
  if (!response.ok) {
    const error = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
    throw new ApiError(response.status, error?.code, error?.message ?? '工作台暂时连接不上，请稍后再试')
  }
  return response
}

export async function api<T>(path: string, options: { method?: string; data?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const form = options.data instanceof FormData
  const response = await request(path, {
    method: options.method ?? 'GET', signal: options.signal,
    headers: options.data !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? options.data as FormData : options.data === undefined ? undefined : JSON.stringify(options.data),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError(response.status, undefined, '工作台暂时连接不上，请稍后再试')
  }
  return response.json() as Promise<T>
}

export async function attachmentBlob(path: string, signal: AbortSignal) {
  return (await request(path, { signal })).blob()
}

export interface WorkbenchContext {
  account: Account | null
  signal: AbortSignal
  go: (href: string, replace?: boolean) => void
  setAccount: (account: Account | null) => void
}
