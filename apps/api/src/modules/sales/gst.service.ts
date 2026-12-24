/** How the GST on counter sales is shared between the centre and the states, for invoices, credit notes and returns. */
import { sql } from 'drizzle-orm'
import { fromPaise, gstState, splitGst, stateLabel, toPaise, type StockUnit } from '@showroom/shared'
import { db } from '../../db/client.ts'

type Taxed = { hsnCode: string | null; taxRate: number; netTotal: string; tax: string }
const zero = () => ({ taxable: 0, cgst: 0, sgst: 0, igst: 0 })
type Sums = ReturnType<typeof zero>
const add = (t: Sums, l: Pick<Taxed, 'netTotal' | 'tax'>, inter: boolean, sign = 1) => {
  const tax = toPaise(l.tax), s = splitGst(tax, inter)
  t.taxable += sign * (toPaise(l.netTotal) - tax); t.cgst += sign * s.cgst; t.sgst += sign * s.sgst; t.igst += sign * s.igst
}
const rupees = (t: Sums) => ({ taxable: fromPaise(t.taxable), cgst: fromPaise(t.cgst), sgst: fromPaise(t.sgst), igst: fromPaise(t.igst) })
const isInter = (seller: string, place: string | null) => !!place && place !== gstState(seller)

/** Null when the shop had no GSTIN on the day: then it is a plain bill. */
export function gstOf(s: { sellerGstin: string | null; placeOfSupply: string | null }, lines: Taxed[]) {
  if (!s.sellerGstin) return null
  const interState = isInter(s.sellerGstin, s.placeOfSupply), all = zero(), groups = new Map<string, { hsnCode: string | null; taxRate: number; t: Sums }>()
  for (const l of lines) {
    const key = `${l.hsnCode ?? ''}|${l.taxRate}`, g = groups.get(key) ?? { hsnCode: l.hsnCode, taxRate: l.taxRate, t: zero() }
    groups.set(key, g); add(g.t, l, interState); add(all, l, interState)
  }
  return { interState, placeOfSupply: stateLabel(s.placeOfSupply ?? s.sellerGstin.slice(0, 2)), ...rupees(all), byHsn: [...groups.values()].map(({ t, ...g }) => ({ ...g, ...rupees(t) })) }
}

type Doc = Taxed & { day: string; kind: 'Invoice' | 'Cancelled invoice' | 'Credit note'; number: string; against: string | null; customer: string; gstin: string | null; seller: string; place: string | null; value: string; unit: StockUnit; quantity: number }
/** Counter sales only. A credit note counts in the month it was made, not the month of its invoice. */
const documents = async (from: string, to: string) => (await db.execute<Doc>(sql`select * from (
  select to_char(s.sold_on, 'YYYY-MM-DD') as day, case when s.status = 'cancelled' then 'Cancelled invoice' else 'Invoice' end as kind, s.number, null as against, s.customer_name as customer, s.customer_gstin as gstin, s.seller_gstin as seller, s.place_of_supply as place, s.total as value,
    coalesce(i.hsn_code, p.hsn_code) as "hsnCode", i.tax_rate::float8 as "taxRate", i.net_total as "netTotal", i.tax, i.stock_unit::text as unit, i.quantity::float8 as quantity
    from sales s join sale_items i on i.sale_id = s.id join product_variants v on v.id = i.variant_id join products p on p.id = v.product_id
  union all
  select to_char(r.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'Credit note', r.number, s.number, s.customer_name, s.customer_gstin, s.seller_gstin, s.place_of_supply, r.amount,
    coalesce(i.hsn_code, p.hsn_code), i.tax_rate::float8, x.net_total, x.tax, i.stock_unit::text, x.quantity::float8
    from sale_returns r join sales s on s.id = r.sale_id join sale_return_items x on x.sale_return_id = r.id join sale_items i on i.id = x.sale_item_id join product_variants v on v.id = i.variant_id join products p on p.id = v.product_id
  ) d where seller is not null and day between ${from} and ${to} order by day, number, "taxRate"`)).rows
const signOf = (d: Doc) => (d.kind === 'Invoice' ? 1 : d.kind === 'Credit note' ? -1 : 0)
const columns = (t: Sums) => { const r = rupees(t); return { 'Taxable value': r.taxable, CGST: r.cgst, SGST: r.sgst, IGST: r.igst } }

/** One row per document and GST rate, as asked for in GSTR-1. */
export async function gstInvoices(from: string, to: string) {
  const rows = new Map<string, { d: Doc; t: Sums }>()
  for (const d of await documents(from, to)) { const key = `${d.number}|${d.taxRate}`, r = rows.get(key) ?? { d, t: zero() }; rows.set(key, r); if (signOf(d)) add(r.t, d, isInter(d.seller, d.place), signOf(d)) }
  return [...rows.values()].map(({ d, t }) => ({
    Date: d.day, Document: d.kind, Number: d.number, 'Against invoice': d.against ?? '', Customer: d.customer, GSTIN: d.gstin ?? '', Type: d.gstin ? 'B2B' : 'B2C', 'Place of supply': stateLabel(d.place ?? d.seller.slice(0, 2)),
    'Total value': fromPaise(signOf(d) * toPaise(d.value) || 0), 'GST rate': `${d.taxRate}%`, ...columns(t),
  }))
}
/** Sold less returned, by HSN code. */
export async function gstByHsn(from: string, to: string) {
  const rows = new Map<string, { d: Doc; q: number; t: Sums }>()
  for (const d of await documents(from, to)) {
    const sign = signOf(d); if (!sign) continue
    const key = `${d.hsnCode ?? ''}|${d.unit}|${d.taxRate}`, r = rows.get(key) ?? { d, q: 0, t: zero() }
    rows.set(key, r); r.q += sign * d.quantity; add(r.t, d, isInter(d.seller, d.place), sign)
  }
  return [...rows.values()].sort((a, b) => (a.d.hsnCode ?? '').localeCompare(b.d.hsnCode ?? '') || a.d.taxRate - b.d.taxRate).map(({ d, q, t }) => ({ 'HSN code': d.hsnCode ?? 'Missing', Unit: d.unit, Quantity: Math.round(q * 1000) / 1000, 'GST rate': `${d.taxRate}%`, ...columns(t) }))
}
