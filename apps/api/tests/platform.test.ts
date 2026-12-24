import { sql } from 'drizzle-orm'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setImageStore, type ImageStore } from '../src/integrations/cloudinary.ts'
import { findDrift } from '../src/modules/inventory/ledger.ts'
import { AppError } from '../src/utils/errors.ts'
import { app, balance, catalogue, Client, customer, db, PASSWORD, PNG, reset, schema, setViewOnly, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>
beforeEach(async () => { await reset(); admin = await staff('super_admin'); k = await catalogue(admin) })

describe('auth and access', () => {
  it('rejects bad logins, cross-site writes and duplicate emails', async () => {
    const c = new Client(); const u = { name: 'Asha', email: 'Asha@Example.test', password: PASSWORD }
    expect((await c.post('/auth/register', u).expect(200)).body.user.permissions).toEqual([])
    await new Client().post('/auth/register', { ...u, email: 'asha@example.TEST' }).expect(409)
    await new Client().post('/auth/login', { email: u.email, password: 'wrong-password' }).expect(401)
    await request(app).post('/api/v1/auth/login').send(u).expect(403)
    await request(app).post('/api/v1/auth/login').set('x-requested-with', 'showroom').set('origin', 'https://evil.test').send(u).expect(403)
    await c.post('/auth/logout').expect(204); expect((await c.get('/auth/me')).body.user).toBeNull()
  })
  it('stores no plain password or session token', async () => {
    await customer(); const { rows } = await db.execute<{ p: string; t: string }>(sql`select password_hash p, token_hash t from users u join sessions s on s.user_id = u.id limit 1`)
    expect(rows[0]!.p).toMatch(/^scrypt\$/); expect(rows[0]!.t).toMatch(/^[0-9a-f]{64}$/)
  })
  it('enforces role permissions on the server', async () => {
    const adj = { variantId: k.tile.variantId, warehouseId: k.wh, countedQty: 5, reason: 'Count' }
    await new Client().post('/admin/inventory/adjustments', adj).expect(401)
    await (await customer()).post('/admin/inventory/adjustments', adj).expect(403)
    const sales = await staff('sales_manager'); await sales.post('/admin/inventory/adjustments', adj).expect(403); await sales.get('/admin/orders').expect(200)
    const inventory = await staff('inventory_manager'); await inventory.post('/admin/inventory/adjustments', adj).expect(201); await inventory.get('/admin/roles').expect(403); await inventory.get('/admin/users').expect(403)
  })
  it('stops an admin from promoting anyone above themselves', async () => {
    const roles = (await admin.get('/admin/roles')).body.roles, sup = roles.find((r: { key: string }) => r.key === 'super_admin').id
    const a = await staff('admin'); await a.post('/admin/users', { name: 'Eve', email: 'eve@example.test', password: PASSWORD, roleId: sup }).expect(403)
    const me = (await admin.get('/auth/me')).body.user.id; await admin.patch(`/admin/users/${me}`, { isActive: false }).expect(409); await a.patch(`/admin/users/${me}`, { password: 'taken-over-123' }).expect(403)
  })
  it('writes an audit trail', async () => { expect((await admin.get('/admin/audit-logs')).body.items.map((x: { entity: string }) => x.entity)).toContain('products') })
})
describe('inventory', () => {
  it('keeps movements immutable', async () => {
    await k.stock(k.tile.variantId, 5)
    await expect(db.execute(sql`update stock_movements set on_hand_delta = 99`)).rejects.toThrow(); await expect(db.execute(sql`delete from stock_movements`)).rejects.toThrow()
  })
  it('adjusts, damages, transfers and values stock', async () => {
    const v = k.tile.variantId; await k.stock(v, 10); const w = { variantId: v, warehouseId: k.wh }
    await admin.post('/admin/inventory/stock-out', { ...w, quantity: 2, kind: 'damage', note: 'Broken' }).expect(201)
    await admin.post('/admin/inventory/stock-out', { ...w, quantity: 20, kind: 'stock_out', note: 'Too many' }).expect(409)
    await admin.post('/admin/inventory/transfers', { fromWarehouseId: k.wh, toWarehouseId: k.wh2, items: [{ variantId: v, quantity: 3 }] }).expect(201)
    await admin.post('/admin/inventory/adjustments', { ...w, countedQty: 4, reason: 'Cycle count' }).expect(201)
    expect(await balance(v)).toEqual({ on: 7, res: 0, dam: 2 }); expect(await findDrift(db)).toEqual([])
    const d = (await admin.get('/admin/dashboard').expect(200)).body; expect(d.inventoryValue).toBe('3500.00'); expect(d.monthly).toHaveLength(12); expect(d.outOfStock).toBe(1)
    for (const r of ['sales', 'products', 'categories', 'valuation', 'tax']) await admin.get(`/admin/reports/${r}?from=2020-01-01&to=2030-01-01`).expect(200)
    for (const p of ['inventory?level=low', 'inventory/movements', 'inventory/slabs', 'customers', 'users', 'enquiries', 'reviews', 'quotations', 'suppliers']) await admin.get(`/admin/${p}`).expect(200)
  })
})
describe('mistri contacts', () => {
  it('saves each person once, finds them, and keeps the list to allowed staff', async () => {
    const m = { name: 'Ramesh Mistri', phone: '98765 43210', trade: 'tile_marble', area: 'Belthara', rate: '₹700 a day' }, { id } = (await admin.post('/admin/mistris', m).expect(201)).body
    await admin.post('/admin/mistris', { name: 'Suresh', phone: '9811111111', trade: 'plumber' }).expect(201); await admin.post('/admin/mistris', { ...m, phone: '12' }).expect(400); await admin.post('/admin/mistris', { ...m, phone: '9822222222', trade: 'pilot' }).expect(400)
    expect((await admin.post('/admin/mistris', { ...m, name: 'Copy', phone: '+91 9876543210' }).expect(409)).body.error.message).toContain('Ramesh Mistri')
    const names = async (q: string) => (await admin.get(`/admin/mistris?${q}`).expect(200)).body.items.map((x: { name: string }) => x.name)
    expect(await names('')).toEqual(['Ramesh Mistri', 'Suresh']); expect(await names('trade=plumber')).toEqual(['Suresh']); expect(await names('q=9876543210')).toEqual(['Ramesh Mistri']); expect(await names('q=belthara&trade=plumber')).toEqual([])
    expect((await admin.get('/admin/search?q=ramesh')).body).toContainEqual(expect.objectContaining({ kind: 'Mistri', label: 'Ramesh Mistri' }))
    expect((await admin.patch(`/admin/mistris/${id}`, { rate: '', isActive: false }).expect(200)).body).toMatchObject({ rate: null, isActive: false, phone: '98765 43210' })
    const sales = await staff('sales_manager'); await sales.get('/admin/mistris').expect(200); await (await staff('store_manager')).del(`/admin/mistris/${id}`).expect(403); await (await staff('inventory_manager')).get('/admin/mistris').expect(403); await new Client().get('/admin/mistris').expect(401)
    await sales.del(`/admin/mistris/${id}`).expect(204); expect(await names('')).toEqual(['Suresh'])
  })
})
describe('lost password', () => {
  const gstin = '09CWPPG8120C1ZK', next = 'a-brand-new-pass', recover = (o: object) => new Client().post('/auth/recover', { gstin, next, ...o }), login = (email: string, password: string) => new Client().post('/auth/login', { email, password })
  it('lets a Super Admin back in once, only with the secret code', async () => {
    const c = await staff('super_admin'), { email } = (await c.get('/auth/me')).body.user; await c.post('/auth/recovery-code', { password: 'not-my-password' }).expect(400); const old = (await c.post('/auth/recovery-code', { password: PASSWORD }).expect(201)).body.code, { code } = (await c.post('/auth/recovery-code', { password: PASSWORD }).expect(201)).body
    // Public facts, such as the GST number and the time, open nothing.
    for (const bad of ['1', gstin, new Date().toISOString(), old]) await recover({ email, code: bad }).expect(400); await recover({ email, code, gstin: '09AAAAA0000A1Z5' }).expect(400); await recover({ email: 'nobody@example.test', code }).expect(400); await recover({ email, code, next: 'short' }).expect(400); await login(email, PASSWORD).expect(200)
    await recover({ email, code: code.toLowerCase().replaceAll('-', ' '), gstin: gstin.toLowerCase() }).expect(204); expect((await c.get('/auth/me')).body.user).toBeNull(); await login(email, PASSWORD).expect(401); await login(email, next).expect(200); await recover({ email, code }).expect(400)
    const log = await db.select().from(schema.auditLogs); expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['recovery_code_made', 'recovery_failed', 'password_recovered'])); expect(JSON.stringify(log)).not.toContain(code)
  })
  it('is only for Super Admins', async () => { const c = await staff('store_manager'); await c.post('/auth/recovery-code', { password: PASSWORD }).expect(403); await c.get('/auth/recovery-code').expect(403); await new Client().post('/auth/recovery-code', { password: PASSWORD }).expect(401) })
})
describe('Cloudinary media', () => {
  const destroyed: string[] = []; let fail = false, seq = 0
  const fake: ImageStore = { configured: () => true, destroy: async (id) => { if (fail) throw new AppError(502, 'delete_failed', 'x'); destroyed.push(id) }, upload: async (_s, folder) => { if (fail) throw new AppError(502, 'upload_failed', 'x'); const publicId = `${folder}/${++seq}`; return { publicId, secureUrl: `https://res.cloudinary.com/t/image/upload/${publicId}.png`, format: 'png', width: 10, height: 10, bytes: 72, resourceType: 'image' } } }
  beforeAll(() => setImageStore(fake)); afterAll(() => setImageStore(null))
  const up = (path = '/media', file = PNG) => admin.agent.post(`/api/v1/admin${path}`).set('x-requested-with', 'showroom').field('folder', 'products/tiles').attach('file', file, 'a.png')
  it('uploads, protects images in use, replaces and deletes', async () => {
    const a = (await up().expect(201)).body; expect(a.publicId).toMatch('showroom/products/tiles/'); await up('/media', Buffer.from('<script>alert(1)</script>')).expect(400)
    const p = k.tile.product; await admin.put(`/admin/products/${k.tile.id}`, { ...p, imageIds: [a.id], brandId: null }).expect(200)
    expect((await admin.del(`/admin/media/${a.id}`).expect(409)).body.error.message).toMatch(/product/)
    const b = (await up(`/media/${a.id}/replace`).expect(200)).body; expect(b.id).toBe(a.id); expect(destroyed).toContain(a.publicId)
    await admin.put(`/admin/products/${k.tile.id}`, { ...p, imageIds: [], brandId: null }).expect(200); await admin.del(`/admin/media/${a.id}`).expect(204); expect(destroyed).toContain(b.publicId)
  })
  it('takes a photo off everything only when staff agreed to exactly that', async () => {
    const a = (await up().expect(201)).body, p = k.tile.product; await admin.put(`/admin/products/${k.tile.id}`, { ...p, imageIds: [a.id], brandId: null }).expect(200); const { body: use } = await admin.get(`/admin/media/${a.id}/usage`); expect(use).toHaveLength(1)
    await admin.del(`/admin/media/${a.id}?places=2`).expect(409); await (await staff('sales_manager')).del(`/admin/media/${a.id}?places=1`).expect(403); expect((await admin.get(`/admin/media/${a.id}/usage`)).body).toHaveLength(1); expect(destroyed).not.toContain(a.publicId)
    fail = true; try { await admin.del(`/admin/media/${a.id}?places=1`).expect(502) } finally { fail = false }; expect((await admin.get(`/admin/products/${k.tile.id}`)).body.images).toHaveLength(1)
    await admin.del(`/admin/media/${a.id}?places=1`).expect(204); expect(destroyed).toContain(a.publicId); expect((await admin.get(`/admin/products/${k.tile.id}`)).body.images).toEqual([])
  })
  it('leaves nothing behind when Cloudinary fails', async () => {
    const a = (await up().expect(201)).body
    fail = true; try { await up().expect(502); await admin.del(`/admin/media/${a.id}`).expect(502) } finally { fail = false }
    expect((await admin.get('/admin/media')).body.total).toBe(1)
  })
  it('says so when no keys are set', async () => { setImageStore(null); try { expect((await up().expect(503)).body.error.code).toBe('cloudinary_not_configured') } finally { setImageStore(fake) } })
})
describe('storefront', () => {
  it('searches, filters and hides internal data', async () => {
    const c = new Client(); expect((await c.get(`/products?q=${k.tile.product.name}&category=tiles&minPrice=50&sort=price_asc`).expect(200)).body.total).toBe(1)
    expect((await c.get('/products?q=%25&inStock=1')).body.total).toBe(0)
    // Filter counts stay inside the search, and common Hindi words work.
    const sum = async (q: string) => ((await c.get(`/facets?q=${encodeURIComponent(q)}`).expect(200)).body as { count: number }[]).reduce((n, f) => n + f.count, 0)
    expect(await sum('no such product')).toBe(0)
    const total = async (q: string) => (await c.get(`/products?q=${encodeURIComponent(q)}`)).body.total
    expect(await total('टाइल')).toBeGreaterThan(0); expect(await total('टाइल')).toBe(await total('tile'))
    await k.slab('Z1'); const p = (await c.get(`/products/${k.marble.slug}`).expect(200)).body; expect(JSON.stringify(p)).not.toMatch(/purchaseCost|rackLocation|minStock/); expect(p.slabs[0].areaSqft).toBeCloseTo(50, 1)
    for (const u of ['home', 'settings', 'categories', 'brands', 'collections', 'facets', 'pages/about']) await c.get(`/${u}`).expect(200)
    expect((await c.get('/cart')).headers['cache-control']).toMatch('no-store'); expect((await request(app).get('/sitemap.xml').expect(200)).text).toContain(k.tile.slug)
    await c.post('/newsletter', { email: 'n@example.test' }).expect(204); await c.post('/contact', { name: 'Al', phone: '9000000000', message: 'Hello there' }).expect(204)
  })
})

describe('view-only website', () => {
  it('lets visitors look and refuses everything else, while staff keep full control', async () => {
    await k.stock(k.tile.variantId, 5)
    const buyer = await customer(); await setViewOnly(true); const guest = new Client()
    await guest.get('/products').expect(200); expect((await guest.get(`/products/${k.tile.slug}`).expect(200)).body.variants[0].available).toBe(5)
    for (const c of [guest, buyer]) {
      const refused = [c.get('/cart'), c.post('/cart/items', { variantId: k.tile.variantId, quantity: 1 }), c.post('/orders', {}), c.get('/orders'), c.post('/quotations', {}), c.put(`/wishlist/${k.tile.id}`), c.post('/addresses', {}), c.post(`/products/${k.tile.slug}/reviews`, { rating: 5, body: 'long enough text' }), c.post('/auth/register', { name: 'New Person', email: 'new@example.test', password: 'long enough password' })]
      for (const r of refused) { const x = await r; expect(x.status).toBe(403); expect(x.body.error.code).toBe('view_only') }
      for (const r of [c.post('/admin/products', {}), c.post('/admin/inventory/stock-in', {}), c.post('/admin/inventory/adjustments', {}), c.post('/admin/media', {}), c.put('/admin/settings', { shop: { viewOnly: false } })]) expect([401, 403]).toContain((await r).status)
    }
    await k.stock(k.tile.variantId, 3); expect((await guest.get(`/products/${k.tile.slug}`)).body.variants[0].available).toBe(8)
  })
})

describe('editable website', () => {
  it('saves sections, resolves photos, protects them from deletion and rejects unsafe links', async () => {
    const guest = new Client(), start = (await guest.get('/settings').expect(200)).body
    expect(start.home.sections.length).toBeGreaterThan(8)
    const [img] = await db.insert(schema.mediaAssets).values({ provider: 'external', publicId: 'site-photo', secureUrl: 'https://res.cloudinary.com/x/image/upload/a.jpg', folder: 'showroom/showroom', altText: 'Yard' }).returning()
    const story = { id: 'yard', type: 'story', title: 'Our yard', body: 'Text', imageId: img!.id, ctaLabel: 'Visit', ctaHref: '/showroom' }
    await admin.put('/admin/settings', { home: { ...start.home, sections: [story, ...start.home.sections] } }).expect(200)
    const now = (await guest.get('/settings').expect(200)).body
    expect(now.home.sections[0]).toMatchObject({ title: 'Our yard', image: { alt: 'Yard' } }); expect(now.business.name).toBe(start.business.name)
    await admin.del(`/admin/media/${img!.id}`).expect(409)
    for (const ctaHref of ['javascript:alert(1)', '//evil.example', 'http://plain.example']) await admin.put('/admin/settings', { home: { sections: [{ ...story, ctaHref }] } }).expect(400)
    await (await staff('store_manager')).put('/admin/settings', { home: { sections: [] } }).expect(403)
    await admin.put('/admin/settings', { home: { sections: [] } }).expect(200); expect((await guest.get('/settings')).body.home.sections).toEqual([])
  })
})

describe('admin tools', () => {
  it('changes many products at once, slab prices included, and logs the old prices', async () => {
    const ids = [k.tile.id, k.marble.id]; await k.slab('BULK-1')
    await admin.post('/admin/products/bulk', { ids, action: 'price', value: 10 }).expect(200)
    expect((await admin.get(`/admin/products/${k.tile.id}`)).body.variants[0].price).toBe('66.00'); expect((await admin.get('/admin/inventory/slabs?q=BULK-1')).body.items[0].sellingPrice).toBe('16500.00')
    const log = (await admin.get('/admin/audit-logs?q=bulk')).body.items[0]; expect(JSON.stringify(log.detail.before)).toContain('60.00')
    await admin.post('/admin/products/bulk', { ids, action: 'status', value: 'draft' }).expect(200); expect((await new Client().get('/products')).body.total).toBe(0)
    await admin.post('/admin/products/bulk', { ids, action: 'price', value: -95 }).expect(400); await admin.post('/admin/products/bulk', { ids: [crypto.randomUUID()], action: 'featured', value: true }).expect(400)
    await (await staff('sales_manager')).post('/admin/products/bulk', { ids, action: 'price', value: 5 }).expect(403)
  })
  it('previews a spreadsheet without saving, then applies only the valid rows', async () => {
    const sku = k.tile.product.variants[0].sku, rows = [{ sku, price: '₹1,250.50', discount: '5', minStock: '' }, { sku: 'NOPE', price: '1' }, { sku, price: '9' }, { sku: k.marble.product.variants[0].sku, price: 'abc' }]
    const price = async () => (await admin.get(`/admin/products/${k.tile.id}`)).body.variants[0].price
    const seen = (await admin.post('/admin/products/import', { rows }).expect(200)).body; expect(seen.changes).toHaveLength(2); expect(seen.errors.map((e: { row: number }) => e.row)).toEqual([3, 4, 5]); expect(await price()).toBe('60.00')
    await admin.post('/admin/products/import', { rows, apply: true }).expect(200); expect(await price()).toBe('1250.50')
    const out = (await admin.get('/admin/products/export').expect(200)).body.find((r: { SKU: string }) => r.SKU === sku); expect(out).toMatchObject({ Price: '1250.50', 'Discount %': 5, 'Reorder at': 2 })
  })
  it('duplicates a product as a hidden draft, more than once', async () => {
    const a = (await admin.post(`/admin/products/${k.tile.id}/duplicate`).expect(201)).body, b = (await admin.post(`/admin/products/${k.tile.id}/duplicate`).expect(201)).body
    expect(a.id).not.toBe(b.id); expect((await admin.get(`/admin/products/${a.id}`)).body).toMatchObject({ status: 'draft', variants: [{ price: '60.00', available: 0 }] })
  })
  it('counts visitors but not staff, and never stores contact details typed into search', async () => {
    const guest = new Client(); await guest.post('/track', { product: k.tile.slug }).expect(204); await guest.post('/track', { product: k.tile.slug }).expect(204); await admin.post('/track', { product: k.tile.slug }).expect(204); await guest.post('/track', { product: 'missing' }).expect(204)
    for (const search of ['Pink  Onyx', 'someone@example.test', '98765 43210']) await guest.post('/track', { search }).expect(204)
    const d = (await admin.get('/admin/insights?days=7').expect(200)).body
    expect(d.daily).toHaveLength(7); expect(d.daily[6].views).toBe(2); expect(d.products[0]).toMatchObject({ id: k.tile.id, views: 2 }); expect(d.searches).toEqual([{ term: 'pink onyx', searches: 1, results: 0 }]); expect(d.health.noPhoto).toBe(2)
    await guest.get('/admin/insights').expect(401)
    const today = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10); expect((await admin.get(`/admin/reports/views?from=${today}&to=${today}`)).body[0].Views).toBe(2)
  })
  it('finds only what each role may see, and keeps notes on enquiries', async () => {
    await new Client().post('/contact', { name: 'Kiran Rao', phone: '9876543210', message: 'Need marble for a lobby' }).expect(204); await k.slab('FIND-77')
    expect((await admin.get('/admin/badges')).body.enquiries).toBe(1); const kinds = async (c: Client, q: string) => (await c.get(`/admin/search?q=${q}`).expect(200)).body.map((x: { kind: string }) => x.kind)
    expect(await kinds(admin, 'kiran')).toEqual(['Enquiry']); expect(await kinds(admin, 'find-77')).toEqual(['Slab']); expect(await kinds(await staff('inventory_manager'), 'kiran')).toEqual([])
    expect(await kinds(admin, 'tiles')).toEqual(['Product', 'Product'])
    const e = (await admin.get('/admin/enquiries?status=open&q=lobby')).body.items[0]; await admin.patch(`/admin/enquiries/${e.id}`, { note: 'Call Monday', isHandled: true }).expect(204)
    expect((await admin.get('/admin/enquiries?status=open')).body.total).toBe(0); expect((await admin.get('/admin/enquiries?status=handled')).body.items[0].note).toBe('Call Monday')
  })
})
