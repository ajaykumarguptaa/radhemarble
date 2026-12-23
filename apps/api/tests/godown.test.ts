import { sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { findDrift } from '../src/modules/inventory/ledger.ts'
import { today } from '../src/modules/sales/sales.service.ts'
import { balance, catalogue, type Client, db, reset, setViewOnly, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>, v: string
// Everything here must work while the public shop is view-only.
beforeEach(async () => { await reset(); await setViewOnly(true); admin = await staff('super_admin'); k = await catalogue(admin); v = k.tile.variantId; await k.stock(v, 10); await k.stock(v, 4, k.wh2) })
const line = (o: object = {}) => ({ variantId: v, warehouseId: k.wh, quantity: 3, unitPrice: '1000', taxRate: 18, ...o })
const sell = (o: object = {}, c = admin) => c.post('/admin/sales', { idempotencyKey: crypto.randomUUID(), soldOn: today(), customerName: 'Ravi Kumar', customerPhone: '9876543210', items: [line()], ...o })
const at = async (warehouseId: string) => (await admin.get(`/admin/inventory/variants/${v}`)).body.find((x: { warehouseId: string }) => x.warehouseId === warehouseId).onHand
const get = async (id: string) => (await admin.get(`/admin/sales/${id}`).expect(200)).body

describe('counter sales', () => {
  it('takes stock from the chosen godown and adds up the bill', async () => {
    const { id, number } = (await sell({ discount: 100, delivery: 50, payment: { amount: 1000, method: 'cash' } }).expect(201)).body
    expect(number).toMatch(/^INV-\d\d-\d\d-0001$/); expect(await at(k.wh)).toBe(7); expect(await at(k.wh2)).toBe(4)
    const s = await get(id), inclusive = s.pricesIncludeTax; expect(Number(s.total)).toBeCloseTo(inclusive ? 2950 : 2900 * 1.18 + 50, 2)
    expect(s.due).toBe((Number(s.total) - 1000).toFixed(2)); expect(s.items[0].unitCost).toBe('500.00'); expect(s.profit).toBe((2900 / (inclusive ? 1.18 : 1) - 1500).toFixed(2))
    expect(await findDrift(db)).toEqual([])
    const pdf = await admin.get(`/admin/sales/${id}/pdf`).expect(200); expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF')
  })
  it('never sells more than is there, even at the same moment, and leaves no gap in bill numbers', async () => {
    await sell({ items: [line({ quantity: 11 })] }).expect(409); await sell({ items: [line(), line({ warehouseId: k.wh2, quantity: 5 })] }).expect(409)
    expect(await balance(v)).toEqual({ on: 14, res: 0, dam: 0 })
    const r = await Promise.all([1, 2, 3, 4].map(() => sell())); expect(r.map((x) => x.status).sort()).toEqual([201, 201, 201, 409])
    expect(r.filter((x) => x.status === 201).map((x) => x.body.number.slice(-4)).sort()).toEqual(['0001', '0002', '0003']); expect(await at(k.wh)).toBe(1); expect(await findDrift(db)).toEqual([])
  })
  it('saves a double click once', async () => {
    const same = { idempotencyKey: crypto.randomUUID() }, r = await Promise.all([sell(same), sell(same), sell(same)])
    expect(new Set(r.map((x) => x.body.id)).size).toBe(1); expect(await at(k.wh)).toBe(7)
  })
  it('records part payments but never more than is due', async () => {
    const { id, total } = (await sell().expect(201)).body, pay = (amount: unknown, kind = 'payment') => admin.post(`/admin/sales/${id}/payments`, { kind, amount, method: 'upi' })
    await pay(1).expect(204); await pay(total).expect(400); await pay(1, 'refund').expect(409); await pay(Number(total) - 1).expect(204); await pay(1).expect(409)
    expect((await get(id)).due).toBe('0.00'); expect((await admin.get('/admin/sales?show=due')).body.total).toBe(0)
    await sell({ payment: { amount: 1e6, method: 'cash' } }).expect(400)
  })
  it('takes goods back in parts, good or damaged, and refunds exactly the line', async () => {
    const { id, total } = (await sell({ items: [line({ unitPrice: '333.33' })], discount: 10 }).expect(201)).body, it0 = (await get(id)).items[0].id
    await admin.post(`/admin/sales/${id}/payments`, { kind: 'payment', amount: total, method: 'cash' }).expect(204)
    const back = (quantity: number, condition: string, warehouseId = k.wh) => admin.post(`/admin/sales/${id}/returns`, { reason: 'Wrong shade', items: [{ saleItemId: it0, quantity, condition, warehouseId }] })
    const got = [(await back(1, 'good', k.wh2).expect(201)).body, (await back(1, 'damaged').expect(201)).body]; await back(2, 'good').expect(409); got.push((await back(1, 'good').expect(201)).body)
    expect(got.reduce((a, x) => a + Number(x.amount), 0)).toBeCloseTo(Number(total), 2); expect(await at(k.wh)).toBe(8); expect(await at(k.wh2)).toBe(5); expect((await balance(v)).dam).toBe(1)
    expect((await get(id)).due).toBe(`-${total}`); await admin.post(`/admin/sales/${id}/payments`, { kind: 'refund', amount: total, method: 'cash' }).expect(204); expect((await get(id)).due).toBe('0.00')
    await admin.post(`/admin/sales/${id}/cancel`, { reason: 'Mistake' }).expect(409); expect(await findDrift(db)).toEqual([])
  })
  it('sells a numbered slab once, and cancelling puts it back', async () => {
    const slabId = await k.slab('CAL-1'), item = { variantId: k.marble.variantId, warehouseId: k.wh, slabId, quantity: 1, unitPrice: 15000, taxRate: 18 }
    await sell({ items: [{ ...item, slabId: null }] }).expect(400); await sell({ items: [{ ...item, warehouseId: k.wh2 }] }).expect(409)
    const { id } = (await sell({ items: [item] }).expect(201)).body; await sell({ items: [item] }).expect(409)
    await admin.post(`/admin/sales/${id}/cancel`, { reason: 'Entered twice' }).expect(204); await admin.post(`/admin/sales/${id}/cancel`, { reason: 'Again' }).expect(409)
    expect((await admin.get('/admin/inventory/slabs?status=available')).body.total).toBe(1); expect((await get(id)).due).toBe('0.00'); await sell({ items: [item] }).expect(201); expect(await findDrift(db)).toEqual([])
  })
  it('checks permissions, dates and closed godowns, and hides cost', async () => {
    const buyer = await staff('purchase_manager'); await sell({}, buyer).expect(403); await buyer.get('/admin/sales').expect(403)
    await sell({ soldOn: '2999-01-01' }).expect(400); await sell({ customerGstin: 'nope' }).expect(400)
    await admin.patch(`/admin/warehouses/${k.wh2}`, { isActive: false }).expect(200); await sell({ items: [line({ warehouseId: k.wh2 })] }).expect(409)
    const { id } = (await sell().expect(201)).body; await db.execute(sql`delete from role_permissions where permission_key = 'reports.view' and role_id = (select id from roles where key = 'sales_manager')`)
    const s = (await (await staff('sales_manager')).get(`/admin/sales/${id}`).expect(200)).body; expect(JSON.stringify(s)).not.toMatch(/unitCost|profit/)
  })
})
describe('purchases, transfers and godowns', () => {
  it('records a bill in one step: supplier, stock, average cost and what we owe', async () => {
    const key = crypto.randomUUID(), body = { idempotencyKey: key, supplier: { businessName: 'Rao Traders' }, warehouseId: k.wh2, supplierInvoice: 'RT-9', billDate: today(), paid: 180, items: [{ variantId: v, quantity: 4, unitCost: 700, taxRate: 18 }] }
    const [a, b] = await Promise.all([admin.post('/admin/purchases/record', body), admin.post('/admin/purchases/record', body)]); expect([a.status, b.status]).toEqual([201, 201]); expect(a.body.id).toBe(b.body.id)
    const again = await admin.post('/admin/purchases/record', body).expect(201); expect(await at(k.wh2)).toBe(8)
    const x = (await admin.get(`/admin/purchases/${again.body.id}`)).body; expect(x.status).toBe('received'); expect(x.receipts[0].supplierInvoice).toBe('RT-9')
    expect((await admin.get('/admin/suppliers/balances')).body).toEqual([{ id: x.supplierId, balance: '3124.00' }]); expect((await admin.get('/admin/suppliers')).body.total).toBe(1)
    expect((await admin.get(`/admin/inventory/variants/${v}`)).body.find((r: { warehouseId: string }) => r.warehouseId === k.wh2).avgCost).toBe('600.00')
    await (await staff('inventory_manager')).post('/admin/purchases/record', { ...body, idempotencyKey: crypto.randomUUID() }).expect(403)
    await admin.post('/admin/purchases/record', { ...body, idempotencyKey: crypto.randomUUID(), supplier: { businessName: 'Ghost' }, items: [{ variantId: k.marble.variantId, quantity: 2, unitCost: 1, taxRate: 18 }] }).expect(400); expect((await admin.get('/admin/suppliers')).body.total).toBe(1)
  })
  it('moves several items together or none', async () => {
    const slabId = await k.slab('CAL-2'), move = (items: object[]) => admin.post('/admin/inventory/transfers', { fromWarehouseId: k.wh, toWarehouseId: k.wh2, vehicle: 'KA01AB1234', items })
    await move([{ variantId: v, quantity: 2 }, { variantId: k.marble.variantId, quantity: 1 }]).expect(409); expect(await at(k.wh)).toBe(10)
    const { number } = (await move([{ variantId: v, quantity: 2 }, { variantId: k.marble.variantId, quantity: 1, slabId }]).expect(201)).body
    expect(await at(k.wh)).toBe(8); expect(await at(k.wh2)).toBe(6); expect((await admin.get(`/admin/inventory/slabs?warehouseId=${k.wh2}`)).body.total).toBe(1)
    const l = (await admin.get(`/admin/inventory/transfers?warehouseId=${k.wh2}`)).body; expect(l.total).toBe(1); expect(l.items[0]).toMatchObject({ number, from: 'Main', to: 'Second', lines: 2 })
    await admin.get(`/admin/inventory/transfers/${number}/pdf`).expect(200); await admin.get('/admin/inventory/transfers/TR-0/pdf').expect(404); expect(await findDrift(db)).toEqual([])
  })
  it('survives opposite transfers and sales at once', async () => {
    const t = (a: string, b: string) => admin.post('/admin/inventory/transfers', { fromWarehouseId: a, toWarehouseId: b, items: [{ variantId: v, quantity: 1 }] })
    const r = await Promise.all([t(k.wh, k.wh2), t(k.wh2, k.wh), sell(), t(k.wh, k.wh2), t(k.wh2, k.wh), sell({ items: [line({ warehouseId: k.wh2, quantity: 1 })] })]); expect(r.map((x) => x.status)).toEqual(Array(6).fill(201))
    expect((await balance(v)).on).toBe(10); expect(await findDrift(db)).toEqual([])
  })
  it('summarises godowns and reports the same totals everywhere', async () => {
    const a = (await sell({ payment: { amount: 500, method: 'cash' } }).expect(201)).body, gone = (await sell().expect(201)).body; await admin.post(`/admin/sales/${gone.id}/cancel`, { reason: 'Mistake' }).expect(204)
    const g = (await admin.get('/admin/godowns')).body; expect(g.map((x: { name: string; value: string }) => [x.name, x.value])).toEqual([['Main', '3500.00'], ['Second', '2000.00']])
    const d = (await admin.get('/admin/dashboard')).body; expect(d).toMatchObject({ totalSales: a.total, salesToday: a.total, salesMonth: a.total, customerDue: (Number(a.total) - 500).toFixed(2), counterSales: 1 }); expect(d.monthly.at(-1).sales).toBe(Number(a.total))
    const rep = async (n: string) => (await admin.get(`/admin/reports/${n}?from=${today()}&to=${today()}`).expect(200)).body
    expect((await rep('sales'))[0].Total).toBe(a.total); expect(await rep('sale-register')).toHaveLength(2); expect((await rep('profit'))[0]).toMatchObject({ Quantity: 3, Cost: '1500.00' })
    expect((await rep('godown-stock'))[0]).toMatchObject({ Godown: 'Main', Opening: 0, In: 13, Out: 6, Closing: 7 }); for (const n of ['purchase-register', 'products', 'categories', 'tax', 'valuation', 'views', 'searches']) await rep(n)
    const inv = (await admin.get(`/admin/inventory?level=in&warehouseId=${k.wh2}`)).body; expect(inv.items[0].places).toEqual([{ id: k.wh2, name: 'Second', available: 4, rack: null }])
    const l = (await admin.get(`/admin/sales?from=${today()}&warehouseId=${k.wh}`)).body; expect(l.total).toBe(2); expect(l.totals).toEqual({ total: a.total, received: '500.00', due: d.customerDue })
    expect((await admin.get('/admin/sales/customers?q=9876')).body).toHaveLength(1); expect((await admin.get('/admin/search?q=ravi')).body[0].kind).toBe('Sale')
  })
})
