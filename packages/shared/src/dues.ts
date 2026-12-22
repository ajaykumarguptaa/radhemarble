import { z } from 'zod'
import { formatINR } from './pricing.ts'

export const DUE_LANGUAGES = { hinglish: 'Hinglish', hi: 'हिन्दी', en: 'English' } as const
export type DueLanguage = keyof typeof DUE_LANGUAGES
export const DUE_MESSAGES = { friendly: 'Friendly reminder', firm: 'Overdue reminder', thanks: 'Payment received' } as const
export type DueMessage = keyof typeof DUE_MESSAGES
export const FOLLOWUPS = { whatsapp: 'WhatsApp', call: 'Phone call', visit: 'Visit', note: 'Note' } as const
export type Followup = keyof typeof FOLLOWUPS

const DEFAULTS: Record<DueLanguage, Record<DueMessage, string>> = {
  hinglish: {
    friendly: 'Namaste {name} ji,\nAapka {amount} bakaya hai.\n{bills}\nSuvidha ho tab payment kar dijiye.\nUPI: {upi}\nDhanyavaad,\n{shop}',
    firm: 'Namaste {name} ji,\nAapka {amount} bakaya hai.\n{bills}\nPayment ki tareekh ko {days} din ho chuke hain.\nKripya payment kar dijiye, ya bataiye kis din karenge.\nUPI: {upi}\nDhanyavaad,\n{shop}',
    thanks: 'Namaste {name} ji,\nAapka {received} ka payment mil gaya.\nReceipt: {receipt}\nAb baaki: {balance}\nDhanyavaad,\n{shop}',
  },
  hi: {
    friendly: 'नमस्ते {name} जी,\nआपका {amount} बकाया है।\n{bills}\nसुविधा हो तब भुगतान कर दीजिए।\nUPI: {upi}\nधन्यवाद,\n{shop}',
    firm: 'नमस्ते {name} जी,\nआपका {amount} बकाया है।\n{bills}\nभुगतान की तारीख को {days} दिन हो चुके हैं।\nकृपया भुगतान कर दीजिए, या बताइए किस दिन करेंगे।\nUPI: {upi}\nधन्यवाद,\n{shop}',
    thanks: 'नमस्ते {name} जी,\nआपका {received} का भुगतान मिल गया।\nरसीद: {receipt}\nअब बाकी: {balance}\nधन्यवाद,\n{shop}',
  },
  en: {
    friendly: 'Hello {name},\nYou have {amount} outstanding with us.\n{bills}\nPlease pay when convenient.\nUPI: {upi}\nThank you,\n{shop}',
    firm: 'Hello {name},\nYou have {amount} outstanding with us.\n{bills}\nIt is {days} days past the payment date.\nPlease pay, or tell us which day you will.\nUPI: {upi}\nThank you,\n{shop}',
    thanks: 'Hello {name},\nWe have received your payment of {received}.\nReceipt: {receipt}\nStill to pay: {balance}\nThank you,\n{shop}',
  },
}
const texts = (l: DueLanguage) => z.object(Object.fromEntries(Object.entries(DEFAULTS[l]).map(([k, v]) => [k, z.string().trim().min(1, 'A message cannot be empty').max(1500).default(v)])) as Record<DueMessage, z.ZodDefault<z.ZodString>>).prefault({})
export const duesSettings = z.object({
  /** Days to pay when a bill has no date of its own. */
  creditDays: z.coerce.number().int().min(0).max(365).default(15),
  /** A customer is not suggested again for this many days after a reminder. */
  remindEvery: z.coerce.number().int().min(1).max(90).default(7),
  upiId: z.string().trim().max(100).regex(/^$|^[\w.-]{2,}@[a-zA-Z][\w.-]*$/, 'Enter a UPI ID like shop@bank').default(''),
  language: z.enum(Object.keys(DUE_LANGUAGES) as [DueLanguage, ...DueLanguage[]]).default('hinglish'),
  messages: z.object({ hinglish: texts('hinglish'), hi: texts('hi'), en: texts('en') }).prefault({}),
}).prefault({})

export type OpenDue = { number: string; day: string; due: string; kind: 'bill' | 'old' }
const OLD: Record<DueLanguage, string> = { hinglish: 'Purana bakaya', hi: 'पुराना बकाया', en: 'Earlier balance' }
const MORE: Record<DueLanguage, string> = { hinglish: 'aur', hi: 'और', en: 'and' }
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** One line per open bill, so the customer can check the total. */
export function dueLines(docs: OpenDue[], language: DueLanguage) {
  const lines = docs.slice(0, 6).map((d) => `• ${d.kind === 'old' ? OLD[language] : d.number} (${shortDate(d.day)}): ${formatINR(d.due)}`)
  return [...lines, ...(docs.length > 6 ? [`• ${MORE[language]} ${docs.length - 6} bill`] : [])].join('\n')
}
/** A line whose value is empty is left out, so a shop without a UPI ID never sends "UPI:". */
export const fillMessage = (template: string, values: Record<string, string | number | null | undefined>) => template.split('\n')
  .filter((line) => ![...line.matchAll(/\{(\w+)\}/g)].some(([, k]) => k! in values && !values[k!])).map((line) => line.replace(/\{(\w+)\}/g, (all, k: string) => (k in values ? String(values[k]) : all))).join('\n').trim()
/** The number in the form wa.me needs, or null when it cannot be on WhatsApp as written. */
export function waNumber(phone: string | null | undefined) {
  const d = (phone ?? '').replace(/\D/g, '')
  if (/^[6-9]\d{9}$/.test(d)) return `91${d}`
  if (/^0[6-9]\d{9}$/.test(d)) return `91${d.slice(1)}`
  if (/^91[6-9]\d{9}$/.test(d)) return d
  return phone?.trim().startsWith('+') && !d.startsWith('91') && d.length >= 9 && d.length <= 15 ? d : null
}
/** The same person written as 98765 43210, 098765 43210 or +91 98765 43210. */
export const phoneKey = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10) || null
