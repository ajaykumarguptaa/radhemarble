import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { today } from '../src/utils/misc.ts'
import { catalogue, type Client, db, reset, schema, setViewOnly, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>, v: string
beforeEach(async () => { await reset(); await setViewOnly(true); admin = await staff('super_admin'); k = await catalogue(admin); v = k.tile.variantId; await k.stock(v, 100); await admin.put('/admin/settings', { checkout: { pricesIncludeTax: true } }).expect(200) })
const ago = (n: number) => new Date(Date.parse(today()) - n * 86_400_000).toISOString().slice(0, 10)
/** A bill of `rupees`, tax included. */
const sell = async (rupees: number, o: object = {}) => (await admin.post('/admin/sales', { idempotencyKey: crypto.randomUUID(), soldOn: today(), customerName: 'Ravi Kumar', customerPhone: '9876543210', items: [{ variantId: v, warehouseId: k.wh, quantity: 1, unitPrice: String(rupees), taxRate: 18 }], ...o }).expect(201)).body.id as string
const bill = async (id: string) => (await admin.get(`/admin/sales/${id}`).expect(200)).body
const list = async (q = '') => (await admin.get(`/admin/dues${q}`).expect(200)).body
const only = async () => { const l = await list(); expect(l.items).toHaveLength(1); return l.items[0].id as string }
const get = async (id: string) => (await admin.get(`/admin/dues/${id}`).expect(200)).body
const collect = (id: string, amount: number, o: object = {}, c = admin) => c.post(`/admin/dues/${id}/collect`, { idempotencyKey: crypto.randomUUID(), amount, method: 'cash', receivedOn: today(), ...o })
/** The statement must always end on the balance. */
const agrees = async (id: string) => { const a = await get(id); expect(a.lines.at(-1)?.balance ?? '0.00').toBe(a.due); return a }

describe('one account per customer', () => {
  it('adds every bill and old balance together, however the phone was typed', async () => {
    await sell(1000, { soldOn: ago(40) }); await sell(500, { customerPhone: '+91 98765 43210', customerName: 'Ravi K' }); const id = await only()
    await admin.post(`/admin/dues/${id}/old`, { amount: 2000, day: ago(200), note: 'Old khata' }).expect(201)
    const a = await agrees(id); expect(a).toMatchObject({ name: 'Ravi Kumar', due: '3500.00', overdue: '3000.00', days: 200 }); expect(a.open.map((d: { due: string }) => d.due)).toEqual(['2000.00', '1000.00', '500.00'])
    expect((await list()).totals).toMatchObject({ due: '3500.00', overdue: '3000.00', customers: 1, age: ['500.00', '1000.00', '0.00', '2000.00'] }); expect((await admin.get('/admin/dashboard')).body.customerDue).toBe('3500.00')
    await sell(700, { customerName: 'Mohan', customerPhone: '' }); await sell(300, { customerName: 'mohan', customerPhone: null }); expect((await list('?q=mohan')).items).toMatchObject([{ due: '1000.00' }])
    expect((await admin.get('/admin/sales/customers?q=98765')).body).toMatchObject([{ customerName: 'Ravi Kumar', due: '3500.00' }])
  })
  it('uses the date on the bill, or the usual credit days', async () => {
    await sell(100, { soldOn: ago(10) }); await sell(200, { soldOn: ago(10), dueOn: ago(3) }); expect((await list()).items[0]).toMatchObject({ overdue: '200.00', days: 3 })
    const { dues } = (await admin.get('/admin/settings')).body; await admin.put('/admin/settings', { dues: { ...dues, creditDays: 5 } }).expect(200); expect((await list()).items[0]).toMatchObject({ overdue: '300.00', days: 5 })
  })
  it('joins two accounts only after staff agree', async () => {
    await sell(1000); await sell(400, { customerName: 'Ravi Bhai', customerPhone: '' }); const two = (await list('?q=bhai')).items[0].id
    expect((await admin.patch(`/admin/dues/${two}`, { phone: '9876543210' }).expect(409)).body.error.code).toBe('account_exists')
    const { id } = (await admin.patch(`/admin/dues/${two}`, { phone: '9876543210', join: true }).expect(200)).body; expect(await only()).toBe(id); expect((await agrees(id)).due).toBe('1400.00')
    await admin.patch(`/admin/dues/${id}`, { address: 'Main road' }).expect(200); await admin.patch(`/admin/dues/${id}`, { language: 'hi' }).expect(200); expect(await get(id)).toMatchObject({ address: 'Main road', language: 'hi', phone: '9876543210' })
  })
})
describe('collecting', () => {
  it('pays the oldest first, once, and never more than is owed', async () => {
    const a = await sell(1000, { soldOn: ago(30) }), b = await sell(500), id = await only(), key = crypto.randomUUID()
    const [x, y] = await Promise.all([collect(id, 1200, { idempotencyKey: key }), collect(id, 1200, { idempotencyKey: key })]); expect(x.body).toEqual(y.body); expect(x.body.balance).toBe('300.00')
    expect((await bill(a)).due).toBe('0.00'); expect(await bill(b)).toMatchObject({ due: '300.00', paidTotal: '200.00' }); await collect(id, 301).expect(400); await collect(id, 0).expect(400); await collect(id, 10, { receivedOn: ago(-1) }).expect(400)
    const both = await Promise.all([collect(id, 300), collect(id, 300)]); expect(both.map((r) => r.status).sort()).toEqual([201, 409]); expect((await list()).items).toHaveLength(0); expect((await agrees(id)).due).toBe('0.00'); expect((await list('?show=settled')).items).toHaveLength(1)
    const pdf = await admin.get(`/admin/dues/receipts/${x.body.id}/pdf`).expect(200); expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF'); expect((await admin.get(`/admin/dues/${id}/pdf`).expect(200)).body.subarray(0, 4).toString()).toBe('%PDF')
    expect((await list()).totals.collectedToday).toBe('1500.00'); expect((await admin.get(`/admin/reports/collections?from=${today()}&to=${today()}`)).body).toHaveLength(2)
  })
  it('puts a bounced cheque back on the bills', async () => {
    const a = await sell(1000), id = await only(); await collect(id, 900, { method: 'cheque', waived: 100 }).expect(201); expect(await bill(a)).toMatchObject({ due: '0.00', paidTotal: '900.00', writtenOff: '100.00' })
    const r = (await agrees(id)).receipts[0].id; await admin.post(`/admin/dues/receipts/${r}/void`, { reason: 'Cheque bounced' }).expect(204); await admin.post(`/admin/dues/receipts/${r}/void`, { reason: 'Cheque bounced' }).expect(409)
    expect(await bill(a)).toMatchObject({ due: '1000.00', paidTotal: '0.00', writtenOff: '0.00' }); expect((await agrees(id)).due).toBe('1000.00'); expect((await list()).totals.collectedToday).toBe('0.00')
  })
  it('sets a refund we owe against other bills', async () => {
    const a = await sell(1000, { payment: { amount: 1000, method: 'cash' } }), b = await sell(1500), it = (await bill(a)).items[0]; await admin.post(`/admin/sales/${a}/returns`, { reason: 'Extra', items: [{ saleItemId: it.id, quantity: 1, warehouseId: k.wh, condition: 'good' }] }).expect(201)
    const id = await only(); expect((await agrees(id)).due).toBe('500.00'); await collect(id, 501).expect(400); expect((await bill(a)).due).toBe('-1000.00'); await collect(id, 500).expect(201); expect([(await bill(a)).due, (await bill(b)).due]).toEqual(['0.00', '0.00']); expect((await agrees(id)).due).toBe('0.00')
  })
  it('never turns a write-off into money we owe when goods come back', async () => {
    const a = await sell(1000), id = await only(); await collect(id, 800, { waived: 200 }).expect(201); const it = (await bill(a)).items[0]
    await admin.post(`/admin/sales/${a}/returns`, { reason: 'Broken', items: [{ saleItemId: it.id, quantity: 1, warehouseId: k.wh, condition: 'good' }] }).expect(201); expect(await bill(a)).toMatchObject({ due: '-800.00', writtenOff: '0.00' }); expect((await agrees(id)).due).toBe('-800.00')
    const c = await sell(300, { customerPhone: '9812345678' }), other = (await list('?q=9812345678')).items[0].id; await admin.post(`/admin/sales/${c}/cancel`, { reason: 'Mistake' }).expect(204); expect((await agrees(other)).due).toBe('0.00')
  })
  it('removes an old balance only while nothing was paid on it', async () => {
    const { id } = (await admin.post('/admin/dues', { name: 'Suresh', phone: '9811111111', amount: 5000, day: ago(90) }).expect(201)).body, old = (await get(id)).open[0].id; await collect(id, 1000, { method: 'upi' }).expect(201); await admin.post(`/admin/dues/old/${old}/cancel`).expect(409)
    await admin.post(`/admin/dues/receipts/${(await get(id)).receipts[0].id}/void`, { reason: 'Wrong person' }).expect(204); await admin.post(`/admin/dues/old/${old}/cancel`).expect(204); expect((await get(id)).due).toBe('0.00')
  })
})
describe('reminders and access', () => {
  it('suggests who to remind and stops when it should', async () => {
    await sell(1000, { soldOn: ago(60) }); const id = await only(), remind = async () => (await list('?show=remind')).items.length; expect(await remind()).toBe(1)
    await admin.post(`/admin/dues/${id}/followups`, { kind: 'whatsapp', note: 'Friendly reminder' }).expect(201); expect(await remind()).toBe(0)
    await db.update(schema.dueFollowups).set({ createdAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(schema.dueFollowups.accountId, id)); expect(await remind()).toBe(1)
    await admin.post(`/admin/dues/${id}/followups`, { kind: 'call', promisedOn: ago(1) }).expect(400); await admin.post(`/admin/dues/${id}/followups`, { kind: 'call', note: 'Will pay today', promisedOn: today() }).expect(201); expect(await remind()).toBe(0); expect((await list('?show=promised')).items).toHaveLength(1)
    await db.update(schema.customerAccounts).set({ promisedOn: ago(2) }); expect(await remind()).toBe(1); await admin.patch(`/admin/dues/${id}`, { remindersOff: true }).expect(200); expect(await remind()).toBe(0); expect((await get(id)).followups).toHaveLength(2)
  })
  it('keeps accounts away from the public and from other staff', async () => {
    await sell(1000); const id = await only(), store = await staff('inventory_manager'); await store.get('/admin/dues').expect(403); await collect(id, 10, {}, store).expect(403)
    const pub = (await admin.get('/settings')).body; expect(pub.dues).toBeUndefined(); expect(pub.business.name).toBe('Radhe Marble')
    const { dues } = (await admin.get('/admin/settings')).body; await admin.put('/admin/settings', { dues: { ...dues, upiId: 'not a upi' } }).expect(400)
    expect((await admin.get(`/admin/search?q=ravi`)).body.some((x: { kind: string }) => x.kind === 'Bakaya')).toBe(true)
  })
})

describe('paid history and deleting a khata', () => {
  const collect = (id: string, amount: number) => admin.post(`/admin/dues/${id}/collect`, { idempotencyKey: crypto.randomUUID(), amount: String(amount), method: 'cash', receivedOn: today() })
  it('keeps everyone who has paid, with what came in and when', async () => {
    await sell(1000); const { id } = (await list()).items[0]; await collect(id, 400).expect(201); expect((await list('?show=settled')).items).toEqual([]); await collect(id, 600).expect(201)
    expect((await list()).items).toEqual([]); expect((await list('?show=settled')).items[0]).toMatchObject({ id, received: '1000.00', lastPaid: today(), due: '0.00' }); const a = (await admin.get(`/admin/dues/${id}`)).body; expect(a.receipts).toHaveLength(2); expect(a.lines).toHaveLength(3)
  })
  it('never deletes a khata that still has money in it', async () => {
    await sell(1000); const { id } = (await list()).items[0]; expect((await admin.del(`/admin/dues/${id}`).expect(409)).body.error).toMatchObject({ code: 'not_settled' }); expect((await list()).items).toHaveLength(1)
  })
  it('deletes, keeps every record, and restores', async () => {
    const sale = await sell(1000), { id } = (await list()).items[0], receipt = (await collect(id, 1000).expect(201)).body.id; await (await staff('sales_manager')).del(`/admin/dues/${id}`); await admin.post(`/admin/dues/${id}/restore`)
    await admin.del(`/admin/dues/${id}`).expect(204); await admin.del(`/admin/dues/${id}`).expect(409); expect((await list('?show=settled')).items).toEqual([]); expect((await list('?show=deleted')).items[0].id).toBe(id); expect((await bill(sale)).total).toBe('1000.00'); expect((await admin.get(`/admin/dues/${id}`)).body.receipts).toHaveLength(1)
    await admin.post(`/admin/dues/${id}/restore`).expect(204); expect((await list('?show=settled')).items[0].id).toBe(id)
    // A cancelled receipt, or a new bill, brings it back by itself.
    await admin.del(`/admin/dues/${id}`).expect(204); await admin.post(`/admin/dues/receipts/${receipt}/void`, { reason: 'Cheque bounced' }).expect(204); expect((await list()).items[0]).toMatchObject({ id, due: '1000.00' }); await collect(id, 1000).expect(201); await admin.del(`/admin/dues/${id}`).expect(204); await sell(50); expect((await list()).items[0].id).toBe(id); expect((await admin.get(`/admin/dues/${id}`)).body.deletedAt).toBeNull()
  })
})
