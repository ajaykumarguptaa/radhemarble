import { beforeEach, describe, expect, it } from 'vitest'
import { today } from '../src/modules/sales/sales.service.ts'
import { catalogue, type Client, reset, staff } from './helpers.ts'

let admin: Client, k: Awaited<ReturnType<typeof catalogue>>, v: string
beforeEach(async () => { await reset(); admin = await staff('super_admin'); k = await catalogue(admin); v = k.tile.variantId; await k.stock(v, 50) })
const sell = (o: object = {}) => admin.post('/admin/sales', { idempotencyKey: crypto.randomUUID(), soldOn: today(), customerName: 'Ravi Kumar', items: [{ variantId: v, warehouseId: k.wh, quantity: 3, unitPrice: '333.35', taxRate: 18 }], ...o })
const get = async (id: string) => (await admin.get(`/admin/sales/${id}`).expect(200)).body
const make = async (o: object = {}) => get((await sell(o).expect(201)).body.id)
const rep = async (n: string) => (await admin.get(`/admin/reports/${n}?from=${today()}&to=${today()}`).expect(200)).body
const setShop = async (o: object) => { const s = (await admin.get('/admin/settings').expect(200)).body; await admin.put('/admin/settings', { business: { ...s.business, ...o } }).expect(200) }
const setHsn = async (hsnCode: string) => admin.put(`/admin/products/${k.tile.id}`, { ...(await admin.get(`/admin/products/${k.tile.id}`)).body, hsnCode })
const MH = '27ABCDE1234F1Z5', sums = (g: Record<string, string>) => Number(g.taxable) + Number(g.cgst) + Number(g.sgst) + Number(g.igst)

describe('gst invoice', () => {
  it('charges CGST and SGST at home, IGST to another state, and lets staff choose', async () => {
    const home = await make({ discount: 10 }); expect(home.gst).toMatchObject({ interState: false, placeOfSupply: '09-Uttar Pradesh', igst: '0.00' }); expect(home.gst.cgst).toBe(home.gst.sgst); expect(sums(home.gst)).toBeCloseTo(Number(home.total), 2)
    const away = await make({ customerGstin: MH }); expect(away.gst).toMatchObject({ interState: true, placeOfSupply: '27-Maharashtra', cgst: '0.00', igst: away.tax }); expect(sums(away.gst)).toBeCloseTo(Number(away.total), 2)
    expect((await make({ customerGstin: MH, placeOfSupply: '09' })).gst.interState).toBe(false); expect((await make({ placeOfSupply: '10' })).gst.placeOfSupply).toBe('10-Bihar'); await sell({ placeOfSupply: '99' }).expect(400)
    for (const x of [home, away]) expect((await admin.get(`/admin/sales/${x.id}/pdf`).expect(200)).body.subarray(0, 4).toString()).toBe('%PDF')
  })
  it('keeps the HSN code of the day, and fills in one that was missing', async () => {
    const early = await make(); expect(early.items[0].hsnCode).toBeNull()
    expect((await setHsn('6907')).status).toBeLessThan(300); expect((await get(early.id)).items[0].hsnCode).toBe('6907')
    const late = await make(); await setHsn('6802'); expect((await get(late.id)).gst.byHsn).toMatchObject([{ hsnCode: '6907', taxRate: 18 }])
  })
  it('stays a plain bill without a GSTIN, and old invoices keep theirs', async () => {
    const old = await make(); await setShop({ gstin: '' }); expect((await get(old.id)).sellerGstin).toMatch(/^09/)
    const plain = await make(); expect(plain.gst).toBeNull(); expect(plain.placeOfSupply).toBeNull(); await admin.get(`/admin/sales/${plain.id}/pdf`).expect(200); expect(await rep('gst-invoices')).toHaveLength(1)
  })
  it('gives a credit note for each return that adds up to the invoice, and reports both', async () => {
    const x = await make({ customerGstin: '09ABCDE1234F1Z5', discount: 7 }), back = () => admin.post(`/admin/sales/${x.id}/returns`, { reason: 'Wrong shade', items: [{ saleItemId: x.items[0].id, quantity: 1, condition: 'good', warehouseId: k.wh }] }).expect(201)
    await back()
    const [inv, cn] = await rep('gst-invoices'); expect(inv).toMatchObject({ Document: 'Invoice', Type: 'B2B', 'Taxable value': x.gst.taxable, CGST: x.gst.cgst, 'GST rate': '18%' }); expect(cn).toMatchObject({ Document: 'Credit note', 'Against invoice': x.number }); expect(Number(cn.CGST)).toBeLessThan(0)
    await back(); await back()
    const s = await get(x.id), add = (f: string) => s.returns.reduce((a: number, r: { gst: Record<string, string> }) => a + Number(r.gst[f]), 0); for (const f of ['taxable', 'cgst', 'sgst']) expect(add(f)).toBeCloseTo(Number(x.gst[f]), 2)
    for (const r of s.returns) { expect(r.gst.cgst).toBe(r.gst.sgst); expect(sums(r.gst)).toBeCloseTo(Number(r.amount), 2) }
    await admin.get(`/admin/sales/${x.id}/returns/${s.returns[0].id}/pdf`).expect(200); await admin.get(`/admin/sales/${x.id}/returns/${x.id}/pdf`).expect(404)
    expect(await rep('gst-hsn')).toEqual([{ 'HSN code': 'Missing', Unit: 'box', Quantity: 0, 'GST rate': '18%', 'Taxable value': '0.00', CGST: '0.00', SGST: '0.00', IGST: '0.00' }])
  })
  it('lists a cancelled invoice at zero', async () => {
    const x = await make(); await admin.post(`/admin/sales/${x.id}/cancel`, { reason: 'Mistake' }).expect(204)
    expect(await rep('gst-invoices')).toMatchObject([{ Document: 'Cancelled invoice', Number: x.number, 'Total value': '0.00', 'Taxable value': '0.00', CGST: '0.00' }]); expect(await rep('gst-hsn')).toEqual([])
  })
})
