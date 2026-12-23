import { QueryClient } from '@tanstack/react-query'

const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
export class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message) } }
export async function api<T = void>(path: string, o: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const form = o.body instanceof FormData
  let res: Response
  try {
    res = await fetch(BASE + path, { method: o.method ?? 'GET', credentials: 'include', signal: o.signal, headers: { 'x-requested-with': 'showroom', ...(o.body !== undefined && !form && { 'content-type': 'application/json' }) }, body: form ? (o.body as FormData) : o.body === undefined ? undefined : JSON.stringify(o.body) })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(0, 'offline', 'We could not reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => null)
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
export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } } })
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
