import type { Account } from '../../shared/workbench'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message) }
}

export const workbenchOrigin = import.meta.env.VITE_WORKBENCH_URL as string | undefined
export const apiUrl = (path: string) => new URL(`api/${path}`, document.baseURI).href

export async function api<T>(path: string, options: { method?: string; data?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const form = options.data instanceof FormData
  const response = await fetch(apiUrl(path), {
    method: options.method ?? 'GET', credentials: 'same-origin', signal: options.signal,
    headers: options.data !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? options.data as FormData : options.data === undefined ? undefined : JSON.stringify(options.data),
  })
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
  if (!response.ok || !data) throw new ApiError(response.status, data?.code, data?.message ?? '工作台暂时连接不上，请稍后再试')
  return data as T
}

export interface WorkbenchContext {
  account: Account | null
  signal: AbortSignal
  go: (hash: string, replace?: boolean) => void
  setAccount: (account: Account | null) => void
}
