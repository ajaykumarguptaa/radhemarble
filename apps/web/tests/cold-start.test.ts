import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, isStartupError, startupRetry, startupDelay, settingsRefresh } from '../src/lib/api'
import { QueryClient, QueryObserver, environmentManager, focusManager } from '@tanstack/react-query'
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); environmentManager.setIsServer(() => true); focusManager.setFocused(undefined) })
describe('public showroom cold starts', () => {
  it('retries temporary gateway responses for public requests and then returns fresh data', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 })).mockResolvedValueOnce(Response.json({ banners: [] }))
    vi.stubGlobal('fetch', fetcher)
    const error = await api('/home').catch(e => e)
    expect(isStartupError(error)).toBe(true)
    expect([0, 1, 2, 3, 4, 5].map(n => startupRetry(n, error))).toEqual([true,true,true,true,true,false])
    expect([0,1,2,3,4].map(n => startupDelay(n,error))).toEqual([2000,5000,10000,20000,30000])
    expect(await api('/home')).toEqual({ banners: [] })
  })
  it('does not extend retry on account, cart or write requests, or ordinary 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream', { status: 503 })))
    for (const path of ['/auth/me', '/cart', '/admin/settings']) expect(isStartupError(await api(path).catch(e=>e))).toBe(false)
    expect(isStartupError(await api('/products/one', { method: 'POST', body: {} }).catch(e=>e))).toBe(false)
    expect(startupRetry(2, new ApiError(503,'error','unavailable'))).toBe(false)
    expect(startupRetry(0,new ApiError(404,'error','not found'))).toBe(false)
  })
  it('keeps aborts intact and does not retry network failure when browser is offline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('Aborted','AbortError') }))
    await expect(api('/home')).rejects.toHaveProperty('name','AbortError')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    vi.stubGlobal('navigator', { onLine: false })
    expect(isStartupError(await api('/home').catch(e=>e))).toBe(false)
    vi.stubGlobal('navigator', { onLine: true })
    expect(isStartupError(await api('/home').catch(e=>e))).toBe(true)
  })
})

describe('foreground settings refresh', () => {
  it('refreshes after ten minutes in an active tab, pauses in the background and stops on unmount', async () => {
    vi.useFakeTimers()
    environmentManager.setIsServer(() => false)
    focusManager.setFocused(true)
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
    let requests = 0
    const observer = new QueryObserver(client, {queryKey: ['settings'], queryFn: async () => ++requests, ...settingsRefresh})
    const stop = observer.subscribe(() => {})
    try {
      await vi.advanceTimersByTimeAsync(0)
      expect(requests).toBe(1)
      await vi.advanceTimersByTimeAsync(599999)
      expect(requests).toBe(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(requests).toBe(2)
      focusManager.setFocused(false)
      await vi.advanceTimersByTimeAsync(600000)
      expect(requests).toBe(2)
      focusManager.setFocused(true)
      await vi.advanceTimersByTimeAsync(600000)
      expect(requests).toBe(3)
    } finally { stop(); client.clear() }
    await vi.advanceTimersByTimeAsync(600000)
    expect(requests).toBe(3)
  })
})
