import { amountInWords, formatStock, toPaise, type Settings, type StockUnit } from '@showroom/shared'
import { date, documentPdf, money, type PdfDoc, type PdfTable } from '../documents/document-pdf.ts'
import type { getTransfer } from '../inventory/inventory.service.ts'
import type { gstOf } from './gst.service.ts'
import type { getSale } from './sales.service.ts'

type Sale = Awaited<ReturnType<typeof getSale>>
type Gst = NonNullable<ReturnType<typeof gstOf>>
type Line = { productName: string; variantName: string; slabNumber: string | null; hsnCode: string | null; stockUnit: StockUnit; quantity: number; unitPrice: string; taxRate: number; netTotal: string; tax: string }
const some = (label: string, v: string, minus = false): [string, string][] => (Number(v) ? [[label, `${minus ? '- ' : ''}${money(v)}`]] : [])
const day = (d: string) => date(new Date(`${d}T12:00:00Z`)), plain = (v: string | number) => money(v).replace('Rs. ', '')
const describe = (i: Pick<Line, 'productName' | 'variantName' | 'slabNumber'>) => `${i.productName}, ${i.variantName}${i.slabNumber ? `, slab ${i.slabNumber}` : ''}`
const goodsTable = (lines: Line[], inclusive: boolean): PdfTable => ({
  cols: [{ x: 48, w: 146, t: 'Item' }, { x: 198, w: 50, t: 'HSN' }, { x: 250, w: 62, t: 'Quantity' }, { x: 314, w: 66, t: inclusive ? 'Rate with GST' : 'Rate' }, { x: 382, w: 66, t: 'Taxable' }, { x: 450, w: 28, t: 'GST' }, { x: 480, w: 67, t: 'Amount' }],
  rows: lines.map((i) => [describe(i), i.hsnCode ?? '-', formatStock(i.quantity, i.stockUnit), plain(i.unitPrice), plain(Number(i.netTotal) - Number(i.tax)), `${i.taxRate}%`, plain(i.netTotal)]),
})
/** Tax by HSN code and rate, with the rate of each half shown beside its amount. */
const taxTable = (g: Gst): PdfTable => {
  const at = (rate: number, v: string) => `${plain(v)} (${rate}%)`
  return g.interState
    ? { cols: [{ x: 48, w: 146, t: 'HSN' }, { x: 250, w: 130, t: 'Taxable' }, { x: 382, w: 165, t: 'IGST' }], rows: g.byHsn.map((h) => [h.hsnCode ?? '-', plain(h.taxable), at(h.taxRate, h.igst)]) }
    : { cols: [{ x: 48, w: 100, t: 'HSN' }, { x: 150, w: 110, t: 'Taxable' }, { x: 262, w: 140, t: 'CGST' }, { x: 404, w: 143, t: 'SGST' }], rows: g.byHsn.map((h) => [h.hsnCode ?? '-', plain(h.taxable), at(h.taxRate / 2, h.cgst), at(h.taxRate / 2, h.sgst)]) }
}
const taxRows = (g: Gst): [string, string][] => [['Taxable value', money(g.taxable)], ...(g.interState ? [['IGST', money(g.igst)] as [string, string]] : [['CGST', money(g.cgst)], ['SGST', money(g.sgst)]] as [string, string][])]
const party = (x: Sale) => ({ party: x.customerName, partyLines: [x.customerPhone, x.customerGstin && `GSTIN ${x.customerGstin}`, x.customerAddress] })
/** The GSTIN printed is the one the shop had on the day. */
const shop = (x: Sale, s: Settings): Settings => ({ ...s, business: { ...s.business, gstin: x.sellerGstin ?? s.business.gstin } })

export const salePdf = (x: Sale, s: Settings) => {
  const due = Number(x.due), g = x.gst, off = x.status === 'cancelled' ? ' (cancelled)' : ''
  const settled: PdfDoc['totals'] = [...some('Goods returned', x.returnedTotal, true), ...some('Paid', x.paidTotal), ...some('Written off', x.writtenOff), ...(due ? [[due > 0 ? 'Balance due' : 'Refund due', money(Math.abs(due)), true] as [string, string, boolean]] : [])]
  const common = { number: x.number, partyLabel: 'Billed to', ...party(x), notes: x.notes ? ['Notes', x.notes] as [string, string] : undefined }
  if (!g) return documentPdf({
    ...common, title: `Bill${off}`, meta: [`Date ${day(x.soldOn)}`], signatures: ['Customer', `For ${s.business.name}`], items: x.items.map((i) => ({ ...i, description: describe(i) })),
    totals: [['Goods', money(x.subtotal)], ...some('Discount', x.discount, true), [x.pricesIncludeTax ? 'GST (included)' : 'GST', money(x.tax)], ...some('Delivery', x.delivery), ['Total', money(x.total), true], ...settled],
  }, s)
  return documentPdf({
    // Goods that carry no GST go on a bill of supply, not a tax invoice.
    ...common, title: `${x.items.every((i) => i.taxRate === 0) ? 'Bill of supply' : 'Tax invoice'}${off}`,
    meta: [`Date ${day(x.soldOn)}`, `Place of supply ${g.placeOfSupply}`, 'Reverse charge: No'],
    table: goodsTable(x.items, x.pricesIncludeTax), summary: taxTable(g),
    totals: [[x.pricesIncludeTax ? 'Goods with GST' : 'Goods', money(x.subtotal)], ...some('Discount', x.discount, true), ...taxRows(g), ...some('Delivery', x.delivery), ['Total', money(x.total), true], ...settled],
    words: amountInWords(toPaise(x.total)), signatures: ['Customer', `Authorised signatory, ${s.business.name}`],
  }, shop(x, s))
}
/** Goods that came back. Lowers the GST the shop owes. */
export const creditNotePdf = (x: Sale, r: Sale['returns'][number], s: Settings) => {
  const lines = r.items.map((n) => ({ ...x.items.find((i) => i.id === n.saleItemId)!, quantity: n.quantity, netTotal: n.netTotal, tax: n.tax }))
  return documentPdf({
    title: 'Credit note', number: r.number, meta: [`Date ${date(r.createdAt)}`, `Against ${x.number} of ${day(x.soldOn)}`, ...(r.gst ? [`Place of supply ${r.gst.placeOfSupply}`] : [])], partyLabel: 'Credited to', ...party(x),
    table: goodsTable(lines, x.pricesIncludeTax), summary: r.gst ? taxTable(r.gst) : undefined,
    totals: [...(r.gst ? taxRows(r.gst) : []), ['Total credit', money(r.amount), true]], words: amountInWords(toPaise(r.amount)), notes: ['Reason', r.reason], signatures: ['Customer', `Authorised signatory, ${s.business.name}`],
  }, shop(x, s))
}
export const challanPdf = (t: Awaited<ReturnType<typeof getTransfer>>, s: Settings) => documentPdf({
  title: 'Transfer challan', number: t.number, meta: [`Date ${date(t.createdAt)}`, `From ${t.from.name}`, ...(t.vehicle ? [`Vehicle ${t.vehicle}`] : [])],
  partyLabel: 'Deliver to', party: t.to.name, partyLines: [t.to.address, t.to.contactName, t.to.contactPhone],
  items: t.items.map((i) => ({ ...i, description: describe(i) })),
  notes: t.note ? ['Notes', t.note] : undefined, signatures: ['Sent by', 'Driver', 'Received by'],
}, s)
