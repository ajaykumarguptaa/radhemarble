/** GST state codes: the first two digits of a GSTIN. */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar',
  '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
}
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/
/** Two digit state code of a well formed GSTIN, or null. */
export const gstState = (gstin?: string | null) => { const g = gstin?.trim().toUpperCase() ?? '', code = g.slice(0, 2); return GSTIN_PATTERN.test(g) && GST_STATES[code] ? code : null }
/** As written in GST returns: 09-Uttar Pradesh. */
export const stateLabel = (code: string) => `${code}-${GST_STATES[code] ?? 'Unknown'}`
export type GstSplit = { cgst: number; sgst: number; igst: number }
/** Within one state the tax is half central and half state. Between states it is all IGST. Paise. */
export const splitGst = (tax: number, interState: boolean): GstSplit => { const sgst = interState ? 0 : Math.floor(tax / 2); return { cgst: interState ? 0 : tax - sgst, sgst, igst: interState ? tax : 0 } }

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'], TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const words = (n: number): string => {
  for (const [size, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) if (n >= size) return `${words(Math.floor(n / size))} ${name} ${words(n % size)}`.trim()
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim()
}
/** Rupees Twelve Thousand Three Hundred and Fifty Paise Only. */
export const amountInWords = (paise: number) => { const p = Math.round(Math.abs(paise)), r = Math.floor(p / 100), c = p % 100; return `Rupees ${words(r) || 'Zero'}${c ? ` and ${words(c)} Paise` : ''} Only` }
