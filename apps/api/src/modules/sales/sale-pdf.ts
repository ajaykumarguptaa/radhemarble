import type { Settings } from '@showroom/shared'
import { date, documentPdf, money } from '../documents/document-pdf.ts'
import type { getTransfer } from '../inventory/inventory.service.ts'
import type { getSale } from './sales.service.ts'

const some = (label: string, v: string, minus = false): [string, string][] => (Number(v) ? [[label, `${minus ? '- ' : ''}${money(v)}`]] : [])
export const salePdf = (x: Awaited<ReturnType<typeof getSale>>, s: Settings) => {
  const due = Number(x.due)
  return documentPdf({
    title: x.status === 'cancelled' ? 'Bill (cancelled)' : 'Bill', number: x.number, meta: [`Date ${date(new Date(`${x.soldOn}T12:00:00Z`))}`],
    partyLabel: 'Billed to', party: x.customerName, partyLines: [x.customerPhone, x.customerGstin && `GSTIN ${x.customerGstin}`, x.customerAddress],
    items: x.items.map((i) => ({ ...i, description: `${i.productName}, ${i.variantName}${i.slabNumber ? `, slab ${i.slabNumber}` : ''}` })),
    totals: [['Goods', money(x.subtotal)], ...some('Discount', x.discount, true), [x.pricesIncludeTax ? 'GST (included)' : 'GST', money(x.tax)], ...some('Delivery', x.delivery), ['Total', money(x.total), true],
      ...some('Goods returned', x.returnedTotal, true), ...some('Paid', x.paidTotal), ...some('Written off', x.writtenOff), ...(due ? [[due > 0 ? 'Balance due' : 'Refund due', money(Math.abs(due)), true] as [string, string, boolean]] : [])],
    notes: x.notes ? ['Notes', x.notes] : undefined, signatures: ['Customer', `For ${s.business.name}`],
  }, s)
}
export const challanPdf = (t: Awaited<ReturnType<typeof getTransfer>>, s: Settings) => documentPdf({
  title: 'Transfer challan', number: t.number, meta: [`Date ${date(t.createdAt)}`, `From ${t.from.name}`, ...(t.vehicle ? [`Vehicle ${t.vehicle}`] : [])],
  partyLabel: 'Deliver to', party: t.to.name, partyLines: [t.to.address, t.to.contactName, t.to.contactPhone],
  items: t.items.map((i) => ({ ...i, description: `${i.productName}, ${i.variantName}${i.slabNumber ? `, slab ${i.slabNumber}` : ''}` })),
  notes: t.note ? ['Notes', t.note] : undefined, signatures: ['Sent by', 'Driver', 'Received by'],
}, s)
