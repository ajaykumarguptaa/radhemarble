import type { Settings } from '@showroom/shared'
import { date, documentPdf, money } from '../documents/document-pdf.ts'
import type { getQuotation } from './quotations.service.ts'

export const quotationPdf = (q: Awaited<ReturnType<typeof getQuotation>>, s: Settings) => documentPdf({
  title: 'Quotation', number: q.number, meta: [`Date ${date(q.createdAt)}`, ...(q.validUntil ? [`Valid until ${date(q.validUntil)}`] : [])],
  partyLabel: 'Prepared for', party: q.customerName, partyLines: [q.customerPhone, q.customerEmail, q.city], items: q.items,
  totals: [['Subtotal', money(q.subtotal)], ...(Number(q.discount) ? [['Discount', `- ${money(q.discount)}`] as [string, string]] : []), [s.checkout.pricesIncludeTax ? 'GST (included)' : 'GST', money(q.tax)], ...(Number(q.delivery) ? [['Delivery', money(q.delivery)] as [string, string]] : []), ['Total', money(q.total), true]],
  notes: q.terms ? ['Terms and conditions', q.terms] : undefined,
}, s)
