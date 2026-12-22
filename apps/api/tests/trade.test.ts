import { beforeEach, describe, expect, it } from 'vitest'
import { findDrift } from '../src/modules/inventory/ledger.ts'
import { address, balance, catalogue, customer, db, reset, staff, type Client } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>
beforeEach(async () => { await reset(); admin = await staff('super_admin'); k = await catalogue(admin) })
describe('quotations', () => {
  it('goes from request to PDF to order, hiding draft prices', async () => {
    await k.stock(k.tile.variantId, 50); const c = await customer()
    const payload = { name: 'Test Customer', phone: '9000000000', projectDetails: 'Two bathrooms', items: [{ variantId: k.tile.variantId, quantity: 10 }] }
    const { id } = (await c.agent.post('/api/v1/quotations').set('x-requested-with', 'showroom').field('payload', JSON.stringify(payload)).expect(201)).body
    expect((await c.get(`/quotations/${id}`)).body).toMatchObject({ pricesVisible: false, total: '0' }); await c.get(`/quotations/${id}/pdf`).expect(409)
    await admin.put(`/admin/quotations/${id}`, { items: [{ variantId: k.tile.variantId, quantity: 10, unitPrice: 900, taxRate: 18 }], discount: 1000, delivery: 500, terms: 'T', validUntil: null, assignedTo: null }).expect(204)
    const st = (s: string) => admin.post(`/admin/quotations/${id}/status`, { status: s })
    await st('approved').expect(409); await st('sent').expect(204)
    expect((await c.get(`/quotations/${id}`)).body.total).toBe('9940.00')
    const pdf = await c.get(`/quotations/${id}/pdf`).expect(200); expect(pdf.headers['content-type']).toMatch('pdf'); expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-')
    await (await customer()).get(`/quotations/${id}`).expect(404)
    await c.post(`/quotations/${id}/respond`, { decision: 'approved' }).expect(204)
    const conv = () => admin.post(`/admin/quotations/${id}/convert`, { shippingAddress: address, paymentMethod: 'cod' })
    const o = (await conv().expect(201)).body; await conv().expect(409)
    expect((await c.get(`/orders/${o.id}`)).body).toMatchObject({ total: '9940.00', status: 'confirmed' }); expect((await balance(k.tile.variantId)).res).toBe(10)
  })
})
describe('purchasing', () => {
  it('receives in parts, caps the total and tracks what is owed', async () => {
    const s = (await admin.post('/admin/suppliers', { businessName: 'Stone Co' }).expect(201)).body.id, v = k.tile.variantId
    const po = (await admin.post('/admin/purchases', { supplierId: s, warehouseId: k.wh, items: [{ variantId: v, quantity: 10, unitCost: 400, taxRate: 18 }, { variantId: k.marble.variantId, quantity: 1, unitCost: 9000, taxRate: 18 }] }).expect(201)).body.id
    const items = (await admin.get(`/admin/purchases/${po}`)).body.items, tile = items.find((i: { variantId: string }) => i.variantId === v).id, slab = items.find((i: { variantId: string }) => i.variantId !== v).id
    const recv = (list: object[]) => admin.post(`/admin/purchases/${po}/receipts`, { items: list })
    await recv([{ purchaseOrderItemId: tile, acceptedQty: 1 }]).expect(409); await admin.post(`/admin/purchases/${po}/approve`).expect(200)
    await recv([{ purchaseOrderItemId: tile, acceptedQty: 5, damagedQty: 1, batchNumber: 'B1' }]).expect(201)
    expect(await balance(v)).toEqual({ on: 5, res: 0, dam: 1 }); expect((await admin.get(`/admin/purchases/${po}`)).body.status).toBe('partially_received')
    await recv([{ purchaseOrderItemId: tile, acceptedQty: 5 }]).expect(409); await recv([{ purchaseOrderItemId: slab, acceptedQty: 1 }]).expect(400)
    await recv([{ purchaseOrderItemId: tile, acceptedQty: 4 }, { purchaseOrderItemId: slab, acceptedQty: 1, slabs: [{ slabNumber: 'X1', lengthMm: 3000, widthMm: 1500, thicknessMm: 18, sellingPrice: 20000 }] }]).expect(201)
    expect((await admin.get(`/admin/purchases/${po}`)).body.status).toBe('received'); expect((await admin.get(`/admin/suppliers/${s}/account`)).body.balance).toBe('15340.00')
    await admin.post('/admin/inventory/supplier-returns', { supplierId: s, variantId: v, warehouseId: k.wh, quantity: 1, source: 'damaged', credit: 472, note: 'Broken box' }).expect(201)
    await admin.post(`/admin/suppliers/${s}/payments`, { amount: 5000 }).expect(204)
    expect((await admin.get(`/admin/suppliers/${s}/account`)).body.balance).toBe('9868.00'); expect(await findDrift(db)).toEqual([])
  })
})
