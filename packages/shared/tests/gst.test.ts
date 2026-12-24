import { describe, expect, it } from 'vitest'
import { amountInWords, computeLines, gstState, splitGst, stateLabel } from '../src/index.ts'

describe('gst', () => {
  it('reads the state from a GSTIN', () => {
    expect(gstState(' 09cwppg8120c1zk ')).toBe('09'); expect(stateLabel('09')).toBe('09-Uttar Pradesh')
    for (const bad of ['', null, undefined, '09ABC', '99CWPPG8120C1ZK']) expect(gstState(bad)).toBeNull()
  })
  it('splits tax without losing a paisa', () => {
    expect(splitGst(1800, false)).toEqual({ cgst: 900, sgst: 900, igst: 0 }); expect(splitGst(101, false)).toEqual({ cgst: 51, sgst: 50, igst: 0 }); expect(splitGst(101, true)).toEqual({ cgst: 0, sgst: 0, igst: 101 })
  })
  it('keeps CGST and SGST equal, with prices before or including tax', () => {
    for (const pricesIncludeTax of [true, false]) for (let unitPaise = 1; unitPaise < 3000; unitPaise += 7) {
      const [l] = computeLines([{ unitPaise, quantity: 3, taxRate: 18 }], { pricesIncludeTax, splitTax: true })
      expect(l!.tax % 2).toBe(0); expect(l!.net).toBe(unitPaise * 3 + (pricesIncludeTax ? 0 : l!.tax))
      expect(Math.abs(l!.tax - unitPaise * 3 * (pricesIncludeTax ? 18 / 118 : 0.18))).toBeLessThanOrEqual(1)
    }
  })
  it('writes amounts the Indian way', () => {
    const w = (n: number) => amountInWords(Math.round(n * 100))
    expect(w(0)).toBe('Rupees Zero Only'); expect(w(0.05)).toBe('Rupees Zero and Five Paise Only'); expect(w(19)).toBe('Rupees Nineteen Only'); expect(w(100)).toBe('Rupees One Hundred Only')
    expect(w(1234567.5)).toBe('Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only'); expect(w(123_00_00_000)).toBe('Rupees One Hundred Twenty Three Crore Only')
  })
})
