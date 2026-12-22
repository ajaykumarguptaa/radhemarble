import type { UseFormReturn } from 'react-hook-form'
import { z } from 'zod'
import { Field, Input } from './ui'
export const phone = z.string().trim().regex(/^\+?[0-9][0-9 -]{8,16}$/, 'Enter a valid phone number')
export const addressSchema = z.object({ name: z.string().trim().min(2, 'Enter a name'), phone, line1: z.string().trim().min(3, 'Enter the street address'), line2: z.string().trim(), city: z.string().trim().min(2, 'Enter a city'), state: z.string().trim().min(2, 'Enter a state'), pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Enter a 6 digit PIN code') })
export type AddressForm = z.infer<typeof addressSchema>
export const emptyAddress: AddressForm = { name: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '' }
/** `prefix` is '' for a flat form, or 'billing.' style for a nested one. */
export function AddressFields({ form, prefix = '', section = 'shipping' }: { form: UseFormReturn<any>; prefix?: string; section?: string }) {
  const err = (k: string) => { let e: any = form.formState.errors; for (const part of (prefix + k).split('.')) e = e?.[part]; return e?.message as string | undefined }, r = (k: string) => form.register(prefix + k), ac = (k: string) => `${section} ${k}`
  return <div className="grid gap-4 sm:grid-cols-2"><Field label="Full name" error={err('name')}><Input {...r('name')} autoComplete={ac('name')} /></Field><Field label="Phone" error={err('phone')}><Input {...r('phone')} type="tel" inputMode="tel" autoComplete={ac('tel')} /></Field><Field label="Street address" error={err('line1')} className="sm:col-span-2"><Input {...r('line1')} autoComplete={ac('address-line1')} /></Field><Field label="Area or landmark" optional className="sm:col-span-2"><Input {...r('line2')} autoComplete={ac('address-line2')} /></Field><Field label="PIN code" error={err('pincode')}><Input {...r('pincode')} inputMode="numeric" maxLength={6} autoComplete={ac('postal-code')} /></Field><Field label="City" error={err('city')}><Input {...r('city')} autoComplete={ac('address-level2')} /></Field><Field label="State" error={err('state')} className="sm:col-span-2"><Input {...r('state')} autoComplete={ac('address-level1')} /></Field></div>
}
export const AddressBlock = ({ a }: { a: { name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string } }) => <address className="text-[.9375rem] not-italic"><span className="font-semibold">{a.name}</span><br />{a.line1}{a.line2 && <>, {a.line2}</>}<br />{a.city}, {a.state} {a.pincode}<br /><span className="text-muted">{a.phone}</span></address>
