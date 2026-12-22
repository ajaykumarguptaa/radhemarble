import { describe, expect, it } from 'vitest'
import { calculateTiles, computeTotals, convertLength, stockUnitPricePaise, sqmToSqft, DEFAULT_ROLES, dueLines, fillMessage, phoneKey, settingsSchema, waNumber } from '../src/index.ts'

const base = { roomLength: 12, roomWidth: 10, roomUnit: 'ft', rooms: 1, tileLength: 2, tileWidth: 2, tileUnit: 'ft', wastagePercent: 10, tilesPerBox: 4 } as const

describe('units', () => {
  it('converts exactly', () => {
    expect(convertLength(1, 'ft', 'in')).toBeCloseTo(12, 10)
    expect(convertLength(2.54, 'cm', 'in')).toBeCloseTo(1, 10)
    expect(sqmToSqft(1)).toBeCloseTo(10.7639, 4)
  })
})
describe('tile calculator', () => {
  it('counts tiles, wastage, boxes and cost', () => {
    const r = calculateTiles({ ...base, pricePerBox: 960 })!
    expect(r).toMatchObject({ roomAreaSqft: 120, tilesWithoutWastage: 30, tilesRequired: 33, extraTiles: 3, boxesRequired: 9, coverageSqft: 144, estimatedCost: 8640 })
  })
  it('agrees across units', () => {
    const metric = calculateTiles({ ...base, roomLength: 365.76, roomWidth: 304.8, roomUnit: 'cm', tileLength: 24, tileWidth: 24, tileUnit: 'in' })!
    expect(metric.tilesRequired).toBe(33)
  })
  it('does not add a tile for floating point dust', () => {
    expect(calculateTiles({ ...base, roomLength: 3, roomWidth: 3, roomUnit: 'm', tileLength: 60, tileWidth: 60, tileUnit: 'cm', wastagePercent: 0 })!.tilesRequired).toBe(25)
  })
  it('multiplies rooms and rejects nonsense', () => {
    expect(calculateTiles({ ...base, rooms: 3 })!.roomAreaSqft).toBe(360)
    expect(calculateTiles({ ...base, tileWidth: 0 })).toBeNull()
    expect(calculateTiles({ ...base, roomLength: NaN })).toBeNull()
  })
})
describe('pricing', () => {
  it('prices a box from a per-sq-ft rate', () => {
    expect(stockUnitPricePaise({ price: '60', priceUnit: 'sqft', discountPercent: '10', coverageSqft: '16' })).toBe(86400)
  })
  it('refuses to price quote-only items or missing coverage', () => {
    expect(stockUnitPricePaise({ price: null, priceUnit: 'quote', discountPercent: 0, coverageSqft: 1 })).toBeNull()
    expect(stockUnitPricePaise({ price: 50, priceUnit: 'sqft', discountPercent: 0, coverageSqft: null })).toBeNull()
  })
  it('taxes after spreading the discount', () => {
    const t = computeTotals([{ unitPaise: 10000, quantity: 1, taxRate: 18 }, { unitPaise: 10000, quantity: 1, taxRate: 5 }], { discountPaise: 2000, deliveryPaise: 500 })
    expect(t).toEqual({ subtotal: 20000, discount: 2000, tax: 1620 + 450, delivery: 500, total: 20570 })
  })
  it('extracts tax when prices include it', () => {
    expect(computeTotals([{ unitPaise: 11800, quantity: 1, taxRate: 18 }], { pricesIncludeTax: true })).toMatchObject({ tax: 1800, total: 11800 })
  })
})
it('inventory manager cannot touch roles', () => {
  expect(DEFAULT_ROLES.inventory_manager!.permissions).not.toContain('roles.manage')
})

describe('dues messages', () => {
  it('writes numbers the way WhatsApp needs them', () => {
    for (const p of ['98765 43210', '098765-43210', '+91 98765 43210', '919876543210']) { expect(waNumber(p)).toBe('919876543210'); expect(phoneKey(p)).toBe('9876543210') }
    expect(waNumber('+971 50 123 4567')).toBe('971501234567'); for (const p of ['', null, '05498 222333', '12345', '+91 1234567890']) expect(waNumber(p)).toBeNull()
  })
  it('fills the message and drops lines with nothing to say', () => {
    const { messages } = settingsSchema.parse({}).dues, bills = dueLines([{ number: 'INV-1', day: '2026-11-04', due: '1250.50', kind: 'bill' }, { number: 'OLD-1', day: '2026-01-02', due: '500', kind: 'old' }], 'hinglish')
    const v = { name: 'Ravi', shop: 'Radhe Marble', amount: '₹1,750.50', bills, days: 12, upi: '' }
    const text = fillMessage(messages.hinglish.firm, v); expect(text).toContain('12 din'); expect(text).toContain('INV-1'); expect(text).toContain('Purana bakaya'); expect(text).not.toContain('UPI'); expect(fillMessage(messages.hinglish.friendly, { ...v, upi: 'radhe@upi' })).toContain('UPI: radhe@upi')
    for (const l of Object.values(messages)) for (const t of Object.values(l)) expect(fillMessage(t, { ...v, received: '₹1', receipt: 'R', balance: '₹2' })).not.toMatch(/[{}]/)
  })
})
