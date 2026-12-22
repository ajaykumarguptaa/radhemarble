import { beforeEach, describe, expect, it } from 'vitest'
import { findDrift } from '../src/modules/inventory/ledger.ts'
import { balance, catalogue, type Client, db, reset, schema, setViewOnly, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>, v: string
beforeEach(async () => { await reset(); await setViewOnly(true); admin = await staff('super_admin'); k = await catalogue(admin); v = k.tile.variantId; await k.stock(v, 10) })
const photo = async () => (await db.insert(schema.mediaAssets).values({ publicId: crypto.randomUUID(), secureUrl: 'https://res.cloudinary.com/demo/image/upload/a.jpg' }).returning())[0]!.id
const item = (o: object = {}, c = admin) => c.post('/admin/inventory/items', { name: 'Kota Blue Stone', categoryId: k.cat, stockUnit: 'piece', priceUnit: 'piece', price: 120, minStock: 5, opening: [{ warehouseId: k.wh, quantity: 40, unitCost: 80, rackLocation: 'A-3' }, { warehouseId: k.wh2, quantity: 10, unitCost: 90 }], ...o })

describe('new stock items', () => {
  it('saves product, photo and opening stock together', async () => {
    const pic = await photo(), { variantId, sku } = (await item({ imageIds: [pic] }).expect(201)).body; expect(sku).toMatch(/^KOT-/)
    const [r] = (await admin.get(`/admin/inventory?variantId=${variantId}`)).body.items; expect(r).toMatchObject({ onHand: 50, value: '4100.00', category: 'Tiles', minStock: 5 }); expect(r.image).toContain('a.jpg'); expect(r.places.find((p: { id: string }) => p.id === k.wh).rack).toBe('A-3')
    expect((await admin.get('/products')).body.items.some((p: { name: string }) => p.name === 'Kota Blue Stone')).toBe(false); expect(await findDrift(db)).toEqual([])
    // A hidden draft can still be sold in person.
    await admin.post('/admin/sales', { idempotencyKey: crypto.randomUUID(), soldOn: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), customerName: 'Ravi Kumar', items: [{ variantId, warehouseId: k.wh, quantity: 1, unitPrice: '120', taxRate: 18 }] }).expect(201)
    await item({ publish: true }).expect(201); expect((await admin.get('/products')).body.items.some((p: { name: string }) => p.name === 'Kota Blue Stone')).toBe(true)
  })
  it('saves nothing when any part is wrong', async () => {
    const before = (await admin.get('/admin/products')).body.total
    await item({ opening: [{ warehouseId: crypto.randomUUID(), quantity: 1 }] }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400)); await item({ opening: [{ warehouseId: k.wh, quantity: 1.5 }] }).expect(400); await item({ price: '' }).expect(400); await item({ opening: [{ warehouseId: k.wh, quantity: 1 }, { warehouseId: k.wh, quantity: 1 }] }).expect(400); await item({ sku: k.tile.product.variants[0].sku }).expect(409)
    expect((await admin.get('/admin/products')).body.total).toBe(before); await item({}, await staff('inventory_manager')).expect(403)
  })
})
describe('stock by category', () => {
  it('adds up everything inside, filters by it and sorts', async () => {
    const pic = await photo(), sub = (await admin.post('/admin/categories', { name: 'My Outdoor Range', parentId: k.cat, imageId: pic }).expect(201)).body.id; await item({ categoryId: sub }).expect(201)
    const rows = (await admin.get('/admin/inventory/categories').expect(200)).body, of = (id: string) => rows.find((x: { id: string }) => x.id === id)
    expect(of(sub)).toMatchObject({ products: 1, value: '4100.00', out: 0 }); expect(of(sub).image).toContain('a.jpg'); expect(of(k.cat)).toMatchObject({ products: 3, value: '9100.00', out: 1 })
    expect((await admin.get(`/admin/inventory?categoryId=${sub}`)).body.total).toBe(1); expect((await admin.get(`/admin/inventory?categoryId=${k.cat}&sort=most`)).body.items.map((x: { onHand: number }) => x.onHand)).toEqual([50, 10, 0])
    expect((await admin.del(`/admin/media/${pic}`)).status).toBe(409)
  })
  it('sets reorder level and rack, and keeps a photo with a movement', async () => {
    await admin.patch(`/admin/inventory/variants/${v}`, { minStock: 12, racks: [{ warehouseId: k.wh, rackLocation: 'B-7' }] }).expect(204); expect((await admin.get('/admin/inventory?level=low')).body.items.map((x: { variantId: string }) => x.variantId)).toEqual([v]); expect((await admin.get(`/admin/inventory/variants/${v}`)).body[0].rackLocation).toBe('B-7')
    const pic = await photo(); await admin.post('/admin/inventory/stock-out', { variantId: v, warehouseId: k.wh, quantity: 2, kind: 'damage', note: 'Broken corner', imageId: pic }).expect(201)
    expect((await admin.get(`/admin/inventory/movements?variantId=${v}`)).body.items[0].photo).toContain('a.jpg'); expect((await admin.del(`/admin/media/${pic}`)).status).toBe(409)
  })
})
describe('stock counts', () => {
  const start = async (o: object = {}) => (await admin.post('/admin/stock-counts', { warehouseId: k.wh, ...o }).expect(201)).body.id as string, put = (id: string, countedQty: number | null, variantId = v) => admin.put(`/admin/stock-counts/${id}/items`, { variantId, countedQty })
  it('corrects only the difference, even when stock moves after counting', async () => {
    const other = (await item().expect(201)).body.variantId, id = await start(); expect((await admin.get(`/admin/stock-counts/${id}`)).body.items).toHaveLength(2)
    await put(id, 8).expect(200); await admin.post('/admin/inventory/stock-out', { variantId: v, warehouseId: k.wh, quantity: 3, kind: 'stock_out', note: 'Sample' }).expect(201)
    await admin.post('/admin/inventory/adjustments', { variantId: v, warehouseId: k.wh, countedQty: 5, reason: 'Recount' }).expect(409)
    expect((await admin.post(`/admin/stock-counts/${id}/apply`).expect(200)).body.changed).toBe(1); expect((await balance(v)).on).toBe(5); expect((await balance(other)).on).toBe(50); expect(await findDrift(db)).toEqual([])
    await admin.post(`/admin/stock-counts/${id}/apply`).expect(409); await put(id, 1).expect(409)
  })
  it('applies once when pressed twice', async () => { const id = await start(); await put(id, 7).expect(200); const r = await Promise.all([1, 2, 3].map(() => admin.post(`/admin/stock-counts/${id}/apply`))); expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409]); expect((await balance(v)).on).toBe(7) })
  it('allows one open count per godown and undoes nothing when cancelled', async () => {
    const r = await Promise.all([1, 2].map(() => admin.post('/admin/stock-counts', { warehouseId: k.wh }))); expect(r.map((x) => x.status).sort()).toEqual([201, 409]); const id = r.find((x) => x.status === 201)!.body.id
    await put(id, 1).expect(200); await admin.post(`/admin/stock-counts/${id}/cancel`).expect(204); expect((await balance(v)).on).toBe(10); await start()
  })
  it('takes in a product found on the shelf, and refuses slabs and part units', async () => {
    const found = (await item({ opening: [] }).expect(201)).body.variantId, id = await start(); await put(id, 4, found).expect(200); await put(id, 1, k.marble.variantId).expect(400); await put(id, 2.5).expect(400)
    await admin.post(`/admin/stock-counts/${id}/apply`).expect(200); expect((await balance(found)).on).toBe(4)
  })
  it('needs something counted, and the right role to apply', async () => {
    const id = await start(), keeper = await staff('store_manager'); await admin.post(`/admin/stock-counts/${id}/apply`).expect(400); await keeper.put(`/admin/stock-counts/${id}/items`, { variantId: v, countedQty: 9 }).expect(200); await keeper.post(`/admin/stock-counts/${id}/apply`).expect(403)
    expect((await admin.get('/admin/stock-counts?status=open')).body.items[0]).toMatchObject({ items: 1, counted: 1, different: 1 })
  })
})
