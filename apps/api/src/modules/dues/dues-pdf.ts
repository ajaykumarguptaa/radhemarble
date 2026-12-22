import type { Settings } from '@showroom/shared'
import { PAID_BY_LABEL } from '@showroom/shared'
import { date, letterhead, money } from '../documents/document-pdf.ts'
import type { getAccount, getReceipt } from './dues.service.ts'

const on = (d: string) => date(new Date(`${d}T12:00:00Z`))
export const WHAT: Record<string, string> = { bill: 'Bill', old: 'Earlier balance', cancelled: 'Bill cancelled', returned: 'Goods returned', payment: 'Received', refund: 'Refund', waiver: 'Written off', reversal: 'Payment cancelled', waiver_back: 'Write-off cancelled' }
type Col = { x: number; w: number; t: string; right?: boolean }
export function statementPdf(a: Awaited<ReturnType<typeof getAccount>>, s: Settings) {
  const { doc, L, R, bottom, ink, soft, rule, y: top } = letterhead({ title: 'Statement of account', number: '', meta: [`Date ${date(new Date())}`], partyLabel: 'Customer', party: a.name, partyLines: [a.phone, a.address] }, s)
  const cols: Col[] = [{ x: L, w: 70, t: 'Date' }, { x: 120, w: 190, t: 'Detail' }, { x: 312, w: 75, t: 'Billed', right: true }, { x: 390, w: 75, t: 'Received', right: true }, { x: 468, w: 79, t: 'Balance', right: true }]
  let y = top
  const line = (cells: string[], bold = false, color = ink) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(color); cells.forEach((t, n) => doc.text(t, cols[n]!.x, y, { width: cols[n]!.w, align: cols[n]!.right ? 'right' : 'left', lineBreak: false })); y += 13; doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke(); y += 7 }
  const head = () => line(cols.map((c) => c.t), true, soft)
  head()
  for (const l of a.lines) {
    if (y > bottom - 20) { doc.addPage(); y = 48; head() }
    line([on(l.day), `${WHAT[l.what]}${l.number ? ` ${l.number}` : ''}`, Number(l.debit) ? money(l.debit) : '', Number(l.credit) ? money(l.credit) : '', money(l.balance)])
  }
  if (y > bottom - 70) { doc.addPage(); y = 48 }
  const due = Number(a.due)
  doc.font('Helvetica-Bold').fontSize(13).fillColor(ink).text(due < 0 ? 'We owe you' : 'Balance due', 300, y + 10, { width: 120 }).text(money(Math.abs(due)), 400, y + 10, { width: R - 400, align: 'right' })
  if (s.dues.upiId && due > 0) doc.font('Helvetica').fontSize(9.5).fillColor(soft).text(`Pay by UPI to ${s.dues.upiId}`, L, y + 12, { width: 240 })
  doc.end(); return doc
}
export function receiptPdf(r: Awaited<ReturnType<typeof getReceipt>>, s: Settings) {
  const { doc, L, R, ink, soft, rule, y: top } = letterhead({ title: r.voidedAt ? 'Receipt (cancelled)' : 'Payment receipt', number: r.number, meta: [`Date ${on(r.receivedOn)}`], partyLabel: 'Received from', party: r.account.name, partyLines: [r.account.phone, r.account.address] }, s)
  let y = top
  const row = (k: string, v: string, bold = false) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 13 : 10).fillColor(bold ? ink : soft).text(k, L, y, { width: 250 }).fillColor(ink).text(v, 300, y, { width: R - 300, align: 'right' }); y += bold ? 26 : 19 }
  row('Amount received', money(r.amount), true); row('Paid by', `${PAID_BY_LABEL[r.method]}${r.reference ? `, ${r.reference}` : ''}`)
  if (Number(r.waived)) row('Written off', money(r.waived))
  y += 6; doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke(); y += 12
  for (const x of r.spread.slice(0, 25)) row(`${x.kind === 'waiver' ? 'Written off on' : 'Towards'} ${x.number}`, money(x.amount))
  if (r.spread.length > 25) row(`and ${r.spread.length - 25} more`, '')
  y += 6; doc.moveTo(L, y).lineTo(R, y).strokeColor(rule).stroke(); y += 12
  row(`Balance on ${date(new Date())}`, money(r.balance), true)
  doc.moveTo(380, y + 60).lineTo(R, y + 60).strokeColor(rule).stroke().font('Helvetica').fontSize(9).fillColor(soft).text(`For ${s.business.name}`, 380, y + 66, { width: R - 380 })
  doc.end(); return doc
}
