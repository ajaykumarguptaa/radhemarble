export const LENGTH_UNITS = ['ft', 'in', 'm', 'cm', 'mm'] as const
export type LengthUnit = (typeof LENGTH_UNITS)[number]

/** Exact definitions: 1 in = 25.4 mm, 1 ft = 304.8 mm. */
const MM_PER: Record<LengthUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }
export const SQFT_PER_SQM = 1_000_000 / (304.8 * 304.8)

export const toMm = (value: number, unit: LengthUnit) => value * MM_PER[unit]
export const convertLength = (value: number, from: LengthUnit, to: LengthUnit) =>
  (value * MM_PER[from]) / MM_PER[to]
export const sqmToSqft = (sqm: number) => sqm * SQFT_PER_SQM
export const sqftToSqm = (sqft: number) => sqft / SQFT_PER_SQM
export const mm2ToSqft = (mm2: number) => mm2 / (304.8 * 304.8)

export const round = (value: number, places = 2) => {
  const factor = 10 ** places
  return Math.round((value + Number.EPSILON) * factor) / factor
}

/** Ceil that ignores floating point dust, so 10.0000000001 tiles is 10 and not 11. */
export const safeCeil = (value: number) => Math.ceil(round(value, 6))

export const PRICE_UNITS = ['sqft', 'sqm', 'box', 'piece', 'slab', 'unit', 'quote'] as const
export type PriceUnit = (typeof PRICE_UNITS)[number]
export const PRICE_UNIT_LABEL: Record<PriceUnit, string> = {
  sqft: 'per sq ft', sqm: 'per sq m', box: 'per box', piece: 'per piece',
  slab: 'per slab', unit: 'per unit', quote: 'Price on request',
}

export const STOCK_UNITS = ['box', 'piece', 'slab', 'bag', 'unit', 'sqft', 'sqm'] as const
export type StockUnit = (typeof STOCK_UNITS)[number]
export const STOCK_UNIT_LABEL: Record<StockUnit, [string, string]> = {
  box: ['box', 'boxes'], piece: ['piece', 'pieces'], slab: ['slab', 'slabs'], bag: ['bag', 'bags'],
  unit: ['unit', 'units'], sqft: ['sq ft', 'sq ft'], sqm: ['sq m', 'sq m'],
}
export const formatStock = (qty: number, unit: StockUnit) =>
  `${qty.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${STOCK_UNIT_LABEL[unit][qty === 1 ? 0 : 1]}`
