import type { Account } from '../../shared/workbench'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message) }
}

const apiOrigin = new URL(import.meta.env.VITE_API_URL || '/',location.origin).origin
export const crossOriginApi = apiOrigin !== location.origin

async function request(path: string, options: RequestInit) {
  const response = await fetch(`${apiOrigin}/api/${path}`, {
    ...options, credentials:crossOriginApi ? 'include' : 'same-origin',
  })
  if (!response.ok) {
    const error = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
    throw new ApiError(response.status, error?.code, error?.message ?? '工作台暂时连接不上，请稍后再试')
  }
  return response
}

type ApiOptions = { method?: string; data?: unknown; signal?: AbortSignal }

export function apiResponse(path: string, options: ApiOptions = {}) {
  const form = options.data instanceof FormData
  return request(path, {
    method: options.method ?? 'GET', signal: options.signal,
    headers: options.data !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? options.data as FormData : options.data === undefined ? undefined : JSON.stringify(options.data),
  })
}

export async function api<T>(path: string, options?: ApiOptions): Promise<T> {
  const response = await apiResponse(path,options)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError(response.status, undefined, '工作台暂时连接不上，请稍后再试')
  }
  return response.json() as Promise<T>
}

export interface WorkbenchContext {
  account: Account | null
  signal: AbortSignal
  go: (href: string, replace?: boolean) => void
  setAccount: (account: Account | null) => void
}
