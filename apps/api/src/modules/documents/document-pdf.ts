import PDFDocument from 'pdfkit'
import { formatStock, type Settings, type StockUnit } from '@showroom/shared'

export const money = (v: string | number) => 'Rs. ' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const date = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
export type PdfDoc = {
  title: string; number: string; meta: string[]; partyLabel: string; party: string; partyLines: (string | null | undefined)[]
  items: { description: string; quantity: number; stockUnit: StockUnit; unitPrice?: string | null; taxRate?: number }[]
  /** Leave out for papers without prices, such as a delivery challan. */
  totals?: [label: string, value: string, bold?: boolean][]; notes?: [string, string]; signatures?: string[]
}
/** Shop name and address, the paper's title and who it is for. Returns where the body starts. */
export function letterhead(q: Pick<PdfDoc, 'title' | 'number' | 'meta' | 'partyLabel' | 'party' | 'partyLines'>, s: Settings) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `${q.title} ${q.number}`, Author: s.business.name } })
  const L = 48, R = 547, ink = '#20201E', soft = '#77736D', accent = '#A66B50', rule = '#E5E1D9'
  const bottom = 770
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(20).text(s.business.name, L, 48, { width: 280 })
  doc.font('Helvetica').fontSize(9).fillColor(soft)
  for (const line of [s.business.address, s.business.phone, s.business.email, s.business.gstin && `GSTIN ${s.business.gstin}`]) if (line) doc.text(line, L, undefined, { width: 260 })
  const headerEnd = doc.y
  doc.font('Helvetica-Bold').fontSize(11).fillColor(accent).text(q.title, 340, 50, { width: R - 340, align: 'right' })
  doc.fillColor(ink).text(q.number, { width: R - 340, align: 'right' })
  doc.font('Helvetica').fontSize(9).fillColor(soft)
  for (const m of q.meta) doc.text(m, 340, undefined, { width: R - 340, align: 'right' })
  const y = Math.max(headerEnd, doc.y) + 20
  doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke()
  doc.fillColor(soft).text(q.partyLabel, L, y + 14).font('Helvetica-Bold').fontSize(11).fillColor(ink).text(q.party).font('Helvetica').fontSize(9).fillColor(soft).text(q.partyLines.filter(Boolean).join('   ') || ' ', { width: R - L })
  return { doc, L, R, bottom, ink, soft, rule, y: doc.y + 18 }
}
export function documentPdf(q: PdfDoc, s: Settings) {
  const { doc, L, R, bottom, ink, soft, rule, y: top } = letterhead(q, s)
  let y = top
  const cols = !q.totals ? [{ x: L, w: 380, t: 'Item' }, { x: 440, w: 107, t: 'Quantity' }] : [{ x: L, w: 235, t: 'Item' }, { x: 290, w: 70, t: 'Quantity' }, { x: 362, w: 75, t: 'Rate' }, { x: 438, w: 32, t: 'Tax' }, { x: 470, w: 77, t: 'Amount' }]
  const head = () => {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(soft)
    cols.forEach((c, i) => doc.text(c.t, c.x, y, { width: c.w, align: i ? 'right' : 'left' }))
    y += 16; doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke(); y += 8
  }
  head()
  for (const i of q.items) {
    doc.font('Helvetica').fontSize(9.5)
    const h = doc.heightOfString(i.description, { width: cols[0]!.w })
    if (y + h > bottom) { doc.addPage(); y = 48; head(); doc.font('Helvetica').fontSize(9.5) }
    doc.fillColor(ink)
    const cells = [i.description, formatStock(i.quantity, i.stockUnit), i.unitPrice ? money(i.unitPrice) : 'To be priced', `${i.taxRate}%`, i.unitPrice ? money(Number(i.unitPrice) * i.quantity) : '-']
    cells.slice(0, cols.length).forEach((t, n) => doc.text(t, cols[n]!.x, y, { width: cols[n]!.w, align: n ? 'right' : 'left' }))
    y += Math.max(h, 24) + 6; doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke(); y += 8
  }
  if (y > bottom - 110) { doc.addPage(); y = 48 }
  const row = (label: string, v: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 9.5).fillColor(bold ? ink : soft).text(label, 330, y, { width: 110 }).fillColor(ink).text(v, 430, y, { width: R - 430, align: 'right' }); y += bold ? 22 : 17
  }
  for (const [l, v, bold] of q.totals ?? []) row(l, v, bold)
  if (q.notes) {
    if (y > bottom - 60) { doc.addPage(); y = 48 }
    doc.font('Helvetica-Bold').fontSize(9).fillColor(ink).text(q.notes[0], L, y + 14).font('Helvetica').fillColor(soft).text(q.notes[1], { width: R - L, lineGap: 2 }); y = doc.y
  }
  if (q.signatures) {
    if (y > bottom - 70) { doc.addPage(); y = 48 }
    const w = (R - L) / q.signatures.length
    q.signatures.forEach((t, n) => { doc.moveTo(L + n * w, y + 64).lineTo(L + n * w + w - 24, y + 64).strokeColor(rule).stroke(); doc.font('Helvetica').fontSize(9).fillColor(soft).text(t, L + n * w, y + 70, { width: w - 24 }) })
  }
  doc.end()
  return doc
}
