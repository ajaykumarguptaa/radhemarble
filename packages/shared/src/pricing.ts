import { SQFT_PER_SQM, type PriceUnit } from './units.ts'

/** Money is handled as integer paise; the database stores numeric(14,2). */
export const toPaise = (value: string | number) => Math.round(Number(value) * 100)
export const fromPaise = (paise: number) => (paise / 100).toFixed(2)
export const formatINR = (value: string | number, digits?: number) => {
  const n = Number(value)
  const d = digits ?? (Number.isInteger(n) ? 0 : 2)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: d, maximumFractionDigits: d,
  }).format(n)
}

export type Priceable = {
  price: string | number | null
  priceUnit: PriceUnit
  discountPercent: string | number
  /** Square feet covered by ONE stock unit (a box, a slab...). */
  coverageSqft: string | number | null
}

/** Discounted price of one stock unit, in paise. Null means "ask for a quotation". */
export function stockUnitPricePaise(p: Priceable): number | null {
  if (p.priceUnit === 'quote' || p.price === null) return null
  const net = Number(p.price) * (1 - Number(p.discountPercent) / 100)
  if (p.priceUnit === 'sqft' || p.priceUnit === 'sqm') {
    const coverage = Number(p.coverageSqft ?? 0)
    if (coverage <= 0) return null
    return Math.round(net * (p.priceUnit === 'sqft' ? coverage : coverage / SQFT_PER_SQM) * 100)
  }
  return Math.round(net * 100)
}

/** Discounted price per DISPLAY unit (e.g. per sq ft), for listings. */
export const displayPrice = (p: Pick<Priceable, 'price' | 'discountPercent' | 'priceUnit'>) =>
  p.price === null || p.priceUnit === 'quote'
    ? null
    : Math.round(Number(p.price) * (100 - Number(p.discountPercent))) / 100

export type TotalsLine = { unitPaise: number; quantity: number; taxRate: number }
export type Totals = { subtotal: number; discount: number; tax: number; delivery: number; total: number }

export type LineResult = { amount: number; discount: number; tax: number; /** What the customer pays for this line. */ net: number }
/**
 * An order-level discount is spread across lines proportionally so that each line is
 * taxed on what is actually charged. All values are paise.
 */
export function computeLines(lines: TotalsLine[], opts: { discountPaise?: number; pricesIncludeTax?: boolean; /** Work out CGST and SGST separately, so the two halves are always equal. */ splitTax?: boolean } = {}): LineResult[] {
  const amounts = lines.map((l) => Math.round(l.unitPaise * l.quantity)), subtotal = amounts.reduce((a, b) => a + b, 0)
  const discount = Math.min(Math.max(opts.discountPaise ?? 0, 0), subtotal)
  let remaining = discount
  return lines.map((line, i) => {
    const amount = amounts[i]!
    const share = i === lines.length - 1 ? remaining : Math.min(remaining, subtotal ? Math.round((discount * amount) / subtotal) : 0)
    remaining -= share
    const taxable = amount - share
    const exact = opts.pricesIncludeTax ? taxable - taxable / (1 + line.taxRate / 100) : (taxable * line.taxRate) / 100
    const tax = opts.splitTax ? 2 * Math.round(exact / 2) : Math.round(exact)
    return { amount, discount: share, tax, net: taxable + (opts.pricesIncludeTax ? 0 : tax) }
  })
}
/** Order, sale and quotation totals, all paise. */
export function computeTotals(lines: TotalsLine[], opts: { discountPaise?: number; deliveryPaise?: number; pricesIncludeTax?: boolean; splitTax?: boolean } = {}): Totals {
  const r = computeLines(lines, opts), sum = (k: keyof LineResult) => r.reduce((a, l) => a + l[k], 0), delivery = Math.max(opts.deliveryPaise ?? 0, 0)
  return { subtotal: sum('amount'), discount: sum('discount'), tax: sum('tax'), delivery, total: sum('net') + delivery }
}
