import type { Request as Request_ } from 'express'
import { edgeClient } from '../src/middleware/http.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker, { renderPage } from '../../web/edge/worker.js'
import { env } from '../src/config/env.ts'
import { catalogue, type Client, reset, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>
beforeEach(async () => { await reset(); admin = await staff('super_admin'); k = await catalogue(admin); await k.stock(k.tile.variantId, 5) })
afterEach(() => { vi.unstubAllGlobals(); env.GOOGLE_PLACES_API_KEY = undefined; env.GOOGLE_DAILY_LIMIT = 30 })
const seo = async (path: string) => (await admin.get(`/seo?path=${encodeURIComponent(path)}`).expect(200)).body

describe('search details', () => {
  it('names the shop, its address and its town', async () => {
    const h = await seo('/'); expect(h.title).toBe('Radhe Marble | Marble, granite and tiles in Belthara Road'); expect(h.description).toContain('Tahsil Road')
    expect(h.jsonLd[0]).toMatchObject({ '@type': 'HomeGoodsStore', name: 'Radhe Marble', alternateName: 'राधे मार्बल', taxID: '09CWPPG8120C1ZK', address: { streetAddress: 'Tahsil Road', addressLocality: 'Belthara Road', addressRegion: 'Uttar Pradesh', postalCode: '221715', addressCountry: 'IN' } })
    expect(JSON.stringify(h.jsonLd)).not.toMatch(/aggregateRating/i); expect((await seo('/contact')).title).toBe('Contact in Belthara Road | Radhe Marble')
  })
  it('describes categories and products, and says when a page does not exist', async () => {
    expect((await seo('/category/tiles')).title).toBe('Tiles in Belthara Road | Radhe Marble'); const p = await seo(`/product/${k.tile.slug}`); expect(p.status).toBe(200); expect(p.jsonLd[0]).toMatchObject({ '@type': 'Product', offers: { price: '960.00', availability: 'https://schema.org/InStock' } })
    for (const x of ['/nope', '/product/none', '/category/none', '/category/tiles/x']) expect(await seo(x)).toMatchObject({ status: 404, noindex: true }); await admin.get('/seo').expect(400)
  })
  it('keeps the shop owner in charge of the wording', async () => {
    await admin.put('/admin/settings', { seo: { homeTitle: 'My title', homeDescription: 'My words', verification: '<meta name="google-site-verification" content="abc-123_X" />' } }).expect(200); expect(await seo('/')).toMatchObject({ title: 'My title', description: 'My words', verification: 'abc-123_X' })
  })
})
describe('pages sent by the edge', () => {
  const shell = '<head><title>x</title></head><body><div id="root"></div></body>', answer = (o: object) => async () => Response.json({ status: 200, title: 'T', heading: 'H', description: 'D', canonical: 'https://a.b/', image: null, noindex: false, siteName: 'S', verification: '', jsonLd: [], links: [], ...o })
  it('writes the details into the HTML and cannot be broken out of', async () => {
    const { html } = await renderPage('/', shell, '', answer({ title: '</title><script>x</script> $& $1', jsonLd: [{ a: '</script><b>' }], links: [{ href: '/category/a', label: 'A' }] })); expect(html).not.toContain('<script>x'); expect(html).not.toContain('</script><b>'); expect(html).toContain('$&#38; $1'); expect(html).toContain('<a href="/category/a">A</a>'); expect(html).toContain('rel="canonical"')
  })
  it('still serves the shop when the API is down, and never asks about private pages', async () => {
    expect(await renderPage('/x', shell, '', async () => { throw new Error('down') })).toEqual({ html: shell, status: 200 }); expect(await renderPage('/x', shell, '', async () => new Response('', { status: 500 }))).toEqual({ html: shell, status: 200 })
    const get = vi.fn(); expect((await renderPage('/admin/dues', shell, '', get)).html).toContain('noindex'); expect(get).not.toHaveBeenCalled()
  })
  it('answers with the right status and security headers', async () => {
    vi.stubGlobal('fetch', vi.fn(answer({ status: 404, noindex: true }))); const assets = { fetch: async (r: Request | URL) => new Response(String(r instanceof Request ? r.url : r).endsWith('.js') ? 'js' : shell) }, w = worker
    const r = await w.fetch(new Request('https://shop.test/nope'), { VITE_API_URL: 'https://api.shop.test/', ASSETS: assets }); expect(r.status).toBe(404); expect(r.headers.get('content-security-policy')).toContain('https://api.shop.test'); expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('https://api.shop.test/api/v1/seo?path=%2Fnope')
    expect(await (await w.fetch(new Request('https://shop.test/a.js'), { ASSETS: assets })).text()).toBe('js')
  })
})
describe('Google reviews', () => {
  const google = { rating: 4.8, userRatingCount: 12, googleMapsUri: 'https://maps.google.com/x', googleMapsLinks: { writeAReviewUri: 'https://g/write', reviewsUri: 'javascript:alert(1)' }, reviews: [{ rating: 5, relativePublishTimeDescription: 'a week ago', originalText: { text: 'Good' }, authorAttribution: { displayName: 'Asha', uri: 'https://g/a', photoUri: 'https://lh3.googleusercontent.com/a' } }] }
  it('shows nothing invented until it is connected', async () => { expect((await admin.get('/google-reviews').expect(200)).body).toEqual({ live: null }); await admin.post('/admin/google/find', { q: 'Radhe Marble' }).expect(409) })
  it('passes on what Google says, stores nothing and stops at the daily limit', async () => {
    env.GOOGLE_PLACES_API_KEY = 'test-key'; await admin.put('/admin/settings', { google: { placeId: 'ChIJtest' } }).expect(200); const call = vi.fn(async (_u: string, _i: RequestInit) => Response.json(google)); vi.stubGlobal('fetch', call)
    const r = await admin.get('/google-reviews'); expect(r.headers['cache-control']).toContain('no-store'); expect(r.body.live).toMatchObject({ rating: 4.8, count: 12, url: 'https://maps.google.com/x', writeUrl: 'https://g/write', reviews: [{ author: 'Asha', text: 'Good' }] }); expect(JSON.stringify(r.body)).not.toContain('test-key')
    await admin.get('/google-reviews'); expect(call).toHaveBeenCalledTimes(2); env.GOOGLE_DAILY_LIMIT = 2; expect((await admin.get('/google-reviews')).body.live).toBeNull(); expect(call).toHaveBeenCalledTimes(2)
    env.GOOGLE_DAILY_LIMIT = 30; vi.stubGlobal('fetch', async () => new Response('{}', { status: 403 })); expect((await admin.get('/google-reviews').expect(200)).body.live).toBeNull()
  })
  it('finds the listing for staff only', async () => {
    env.GOOGLE_PLACES_API_KEY = 'test-key'; vi.stubGlobal('fetch', async () => Response.json({ places: [{ id: 'ChIJ1', displayName: { text: 'Radhe Marble' }, formattedAddress: 'Tahsil Road' }] })); expect((await admin.post('/admin/google/find', { q: 'Radhe Marble' }).expect(200)).body).toEqual([{ id: 'ChIJ1', name: 'Radhe Marble', address: 'Tahsil Road' }]); await (await staff('sales_manager')).post('/admin/google/find', { q: 'Radhe Marble' }).expect(403)
  })
})

describe('the API behind the edge', () => {
  afterEach(() => vi.unstubAllGlobals())
  const env = { API_ORIGIN: 'https://api.test/', EDGE_SECRET: 's'.repeat(40), ASSETS: { fetch: async () => new Response('asset') } }
  it('relays requests with the cookie, body and real visitor address', async () => {
    const seen = vi.fn(async (_u: string, _i: RequestInit & { body?: ReadableStream }) => new Response('{}', { status: 201, headers: { 'set-cookie': 'sr_session=x; HttpOnly' } })); vi.stubGlobal('fetch', seen)
    const r = await worker.fetch(new Request('https://shop.test/api/v1/auth/login?x=1', { method: 'POST', body: '{"a":1}', headers: { cookie: 'c=1', 'cf-connecting-ip': '203.0.113.9', 'x-client-ip': '1.1.1.1', 'x-edge-key': 'forged' } }), env)
    expect(r.status).toBe(201); expect(r.headers.get('set-cookie')).toContain('sr_session'); const [to, init] = seen.mock.calls[0]!, h = new Headers(init.headers); expect(to).toBe('https://api.test/api/v1/auth/login?x=1'); expect(await new Response(init.body).text()).toBe('{"a":1}')
    expect([h.get('cookie'), h.get('x-client-ip'), h.get('x-edge-key')]).toEqual(['c=1', '203.0.113.9', env.EDGE_SECRET])
    vi.stubGlobal('fetch', async () => { throw new Error('down') }); expect((await worker.fetch(new Request('https://shop.test/api/v1/home'), env)).status).toBe(503)
  })
  it('believes the visitor address only with the right secret', () => {
    const ip = (key: string, client: string) => { const req = { ip: '10.0.0.1', get: (n: string) => (n === 'x-edge-key' ? key : client) } as unknown as Request_; edgeClient(env.EDGE_SECRET)(req, {} as never, () => {}); return req.ip }
    expect(ip(env.EDGE_SECRET, '203.0.113.9')).toBe('203.0.113.9'); expect(ip('wrong', '203.0.113.9')).toBe('10.0.0.1'); expect(ip(env.EDGE_SECRET, 'not-an-ip')).toBe('10.0.0.1')
  })
})
