import { QueryClient } from '@tanstack/react-query'

const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
export class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message) } }
// Only public, read-only showroom queries get the longer cold-start recovery window.
const PUBLIC_READ = /^\/(?:home|settings|categories|brands|collections|products(?:\/[a-z0-9_-]+)?|facets|pages\/(?:about|privacy|terms))(?:\?|$)/i
export const isStartupError = (e: unknown) => e instanceof ApiError && e.code === 'server_starting'
export const settingsRefresh = { staleTime: 300_000, refetchInterval: 600_000, refetchIntervalInBackground: false, refetchOnWindowFocus: true } as const
export const startupRetry = (n: number, e: unknown) => isStartupError(e) ? n < 5 : n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500)
export const startupDelay = (n: number, e: unknown) => isStartupError(e) ? [2000, 5000, 10000, 20000, 30000][Math.min(n, 4)]! : Math.min(1000 * 2 ** n, 30000)
export async function api<T = void>(path: string, o: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const form = o.body instanceof FormData
  const publicRead = (o.method ?? 'GET').toUpperCase() === 'GET' && o.body === undefined && PUBLIC_READ.test(path)
  let res: Response
  try {
    res = await fetch(BASE + path, { method: o.method ?? 'GET', credentials: 'include', signal: o.signal, headers: { 'x-requested-with': 'showroom', ...(o.body !== undefined && !form && { 'content-type': 'application/json' }) }, body: form ? (o.body as FormData) : o.body === undefined ? undefined : JSON.stringify(o.body) })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    if (publicRead && !(typeof navigator !== 'undefined' && navigator.onLine === false)) throw new ApiError(0, 'server_starting', 'The showroom server is temporarily unavailable. Please try again shortly.')
    throw new ApiError(0, 'offline', 'We could not reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (publicRead && [502, 503, 504].includes(res.status)) throw new ApiError(res.status, 'server_starting', 'The showroom server is temporarily unavailable. Please try again shortly.')
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Please try again.')
  return data as T
}
export const fileUrl = (path: string) => BASE + path
/** XHR, because fetch cannot report upload progress. */
export const upload = <T>(path: string, form: FormData, onProgress: (fraction: number) => void) => new Promise<T>((ok, no) => {
  const x = new XMLHttpRequest(); x.open('POST', BASE + path); x.withCredentials = true; x.setRequestHeader('x-requested-with', 'showroom')
  x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
  x.onload = () => { let d: any = null; try { d = JSON.parse(x.responseText) } catch { /* not JSON */ } x.status < 300 ? ok(d) : no(new ApiError(x.status, d?.error?.code ?? 'error', d?.error?.message ?? 'Upload failed')) }
  x.onerror = () => no(new ApiError(0, 'offline', 'Upload interrupted. Check your connection.')); x.send(form)
})
export const qs = (o: Record<string, unknown>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '' && v !== null && v !== false) p.set(k, v === true ? '1' : String(v)); const s = p.toString(); return s ? `?${s}` : '' }
export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: startupRetry, retryDelay: startupDelay } } })
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
