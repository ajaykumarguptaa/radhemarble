import { sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { findDrift } from '../src/modules/inventory/ledger.ts'
import { address, balance, catalogue, checkout, customer, db, reset, staff, type Client } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>
beforeEach(async () => { await reset(); admin = await staff('super_admin'); k = await catalogue(admin) })
const add = (c: Client, variantId: string, quantity = 1, slabId?: string) => c.post('/cart/items', { variantId, quantity, slabId })
const status = (id: string, s: string) => admin.post(`/admin/orders/${id}/status`, { status: s })
const noDrift = async () => expect(await findDrift(db)).toEqual([])
const delivered = async (c: Client, qty: number) => {
  await add(c, k.tile.variantId, qty).expect(201); const id = (await checkout(c).expect(201)).body.id
  for (const s of ['confirmed', 'dispatched', 'delivered']) await status(id, s).expect(204)
  return id as string
}
describe('checkout and stock', () => {
  it('prices from the server, reserves, dispatches and never drifts', async () => {
    await k.stock(k.tile.variantId, 10); const c = await customer()
    const cart = (await add(c, k.tile.variantId, 3).expect(201)).body
    expect(cart.totals).toMatchObject({ subtotal: '2880.00', tax: '518.40', total: '3398.40' })
    const { id } = (await checkout(c).expect(201)).body
    expect(await balance(k.tile.variantId)).toEqual({ on: 10, res: 3, dam: 0 })
    expect((await c.get('/cart')).body.items).toEqual([])
    expect((await c.get('/orders')).body.items[0].itemCount).toBe(1)
    await status(id, 'delivered').expect(409)
    await status(id, 'confirmed').expect(204); await status(id, 'dispatched').expect(204)
    expect(await balance(k.tile.variantId)).toEqual({ on: 7, res: 0, dam: 0 }); await noDrift()
  })
  it('lets only one of many simultaneous buyers take the last box', async () => {
    await k.stock(k.tile.variantId, 1)
    const buyers = await Promise.all(Array.from({ length: 6 }, customer))
    for (const b of buyers) await add(b, k.tile.variantId).expect(201)
    const codes = (await Promise.all(buyers.map((b) => checkout(b)))).map((r) => r.status)
    expect(codes.filter((s) => s === 201)).toHaveLength(1); expect(codes.filter((s) => s === 409)).toHaveLength(5)
    expect(await balance(k.tile.variantId)).toEqual({ on: 1, res: 1, dam: 0 }); await noDrift()
  })
  it('sells a slab once, and brings it back on cancel', async () => {
    const slab = await k.slab('S-1'), [a, b] = [await customer(), await customer()]
    await add(a, k.marble.variantId, 1).expect(400)
    await add(a, k.marble.variantId, 1, slab).expect(201); await add(b, k.marble.variantId, 1, slab).expect(201)
    const rs = await Promise.all([checkout(a), checkout(b)]); expect(rs.map((r) => r.status).sort()).toEqual([201, 409])
    const won = rs[0]!.status === 201 ? a : b, lost = won === a ? b : a, id = rs.find((r) => r.status === 201)!.body.id
    expect((await lost.get('/cart')).body.items[0].issue).toMatch(/taken/)
    await lost.post(`/orders/${id}/cancel`).expect(404)
    await won.post(`/orders/${id}/cancel`).expect(204); await checkout(lost).expect(201)
    await noDrift()
  })
  it('a sold slab can never be ordered again', async () => {
    const slab = await k.slab('S-2'), c = await customer(); await add(c, k.marble.variantId, 1, slab).expect(201)
    const { id } = (await checkout(c).expect(201)).body; await status(id, 'confirmed'); await status(id, 'dispatched').expect(204)
    await add(await customer(), k.marble.variantId, 1, slab).expect(409)
    expect((await c.get(`/products/${k.marble.slug}`)).body.slabs).toEqual([])
  })
  it('repeats a retried checkout instead of ordering twice', async () => {
    await k.stock(k.tile.variantId, 5); const c = await customer(); await add(c, k.tile.variantId).expect(201)
    const key = { idempotencyKey: crypto.randomUUID() }
    const [x, y] = await Promise.all([checkout(c, key), checkout(c, key)])
    expect(x!.body.id).toBeTruthy(); expect(x!.body.id).toBe(y!.body.id); expect((await balance(k.tile.variantId)).res).toBe(1)
  })
  it('spreads one order over two warehouses', async () => {
    await k.stock(k.tile.variantId, 3); await k.stock(k.tile.variantId, 2, k.wh2); const c = await customer()
    await add(c, k.tile.variantId, 6).expect(409); await add(c, k.tile.variantId, 5).expect(201); await checkout(c).expect(201)
    expect((await balance(k.tile.variantId)).res).toBe(5)
  })
  it('refuses a stale total and a variant that was switched off', async () => {
    await k.stock(k.tile.variantId, 5); const c = await customer(); await add(c, k.tile.variantId).expect(201)
    expect((await checkout(c, { expectedTotal: '1.00' }).expect(409)).body.error.code).toBe('cart_changed')
    await db.execute(sql`update product_variants set is_active = false where id = ${k.tile.variantId}`)
    await checkout(c).expect(409); expect((await balance(k.tile.variantId)).res).toBe(0)
  })
  it('holds manual-payment orders until staff confirm the money', async () => {
    await admin.put('/admin/settings', { checkout: { manualEnabled: true } }).expect(200)
    await k.stock(k.tile.variantId, 5); const c = await customer(); await add(c, k.tile.variantId)
    const { id } = (await checkout(c, { paymentMethod: 'manual' }).expect(201)).body
    await status(id, 'confirmed').expect(204); await status(id, 'dispatched').expect(409)
    await admin.post(`/admin/orders/${id}/confirm-payment`, { reference: 'UTR1' }).expect(204); await status(id, 'dispatched').expect(204)
    await checkout(c, { paymentMethod: 'online' }).expect(400)
  })
  it('restocks a return only after inspection, keeping damaged pieces out', async () => {
    await k.stock(k.tile.variantId, 10); const c = await customer(), id = await delivered(c, 4)
    const item = (await c.get(`/orders/${id}`)).body.items[0].id
    const rt = (await c.post(`/orders/${id}/returns`, { reason: 'Wrong shade', items: [{ orderItemId: item, quantity: 3 }] }).expect(201)).body.id
    await c.post(`/orders/${id}/returns`, { reason: 'Wrong shade', items: [{ orderItemId: item, quantity: 2 }] }).expect(409)
    await admin.post(`/admin/returns/${rt}/resolve`, { status: 'approved' }).expect(204)
    expect(await balance(k.tile.variantId)).toEqual({ on: 6, res: 0, dam: 0 })
    const ri = (await c.get(`/orders/${id}`)).body.returns[0].items[0].id
    const done = (restockedQty: number, damagedQty: number) => admin.post(`/admin/returns/${rt}/resolve`, { status: 'completed', warehouseId: k.wh, inspections: [{ returnItemId: ri, restockedQty, damagedQty }] })
    await done(3, 3).expect(400); await done(1, 2).expect(204); await done(1, 2).expect(409)
    expect(await balance(k.tile.variantId)).toEqual({ on: 7, res: 0, dam: 2 }); await noDrift()
  })
  it('merges the guest cart at sign-in', async () => {
    await k.stock(k.tile.variantId, 5); const { Client } = await import('./helpers.ts'); const g = new Client()
    await add(g, k.tile.variantId, 2).expect(201)
    await g.post('/auth/register', { name: 'Guest Now', email: 'guest@example.test', password: 'long-enough-pass' }).expect(200)
    expect((await g.get('/cart')).body.items[0].quantity).toBe(2)
  })
})
