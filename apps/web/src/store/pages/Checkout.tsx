import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import { formatINR, formatStock, type PaymentMethod } from '@showroom/shared'
import { AddressBlock, AddressFields, addressSchema, emptyAddress, type AddressForm } from '@/components/AddressFields'
import { Seo } from '@/components/Seo'
import { Totals } from '@/components/Totals'
import { Button, Check, Empty, Field, LinkButton, Loading, Textarea } from '@/components/ui'
import { api, ApiError } from '@/lib/api'
import { toast, useCart, useMe } from '@/lib/hooks'
import type { Address } from '@/lib/types'

type Options = { cod: boolean; manual: boolean; online: boolean; manualInstructions: string }
const schema = z.object({ ship: addressSchema, same: z.boolean(), bill: z.any(), notes: z.string().max(1000), save: z.boolean() }).superRefine((v, c) => { if (!v.same) { const r = addressSchema.safeParse(v.bill); if (!r.success) r.error.issues.forEach((i) => c.addIssue({ ...i, path: ['bill', ...i.path] } as never)) } })
type FormValues = { ship: AddressForm; same: boolean; bill: AddressForm; notes: string; save: boolean }
const pick = (a: Address): AddressForm => ({ name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 ?? '', city: a.city, state: a.state, pincode: a.pincode })
export default function Checkout() {
  const { data: cart } = useCart(), { user } = useMe(), nav = useNavigate(), qc = useQueryClient(), key = useRef(crypto.randomUUID()), done = useRef(false)
  const { data: saved } = useQuery({ queryKey: ['addresses'], queryFn: () => api<Address[]>('/addresses') }), { data: opt } = useQuery({ queryKey: ['checkout-options'], queryFn: () => api<Options>('/checkout/options') })
  const [addr, setAddr] = useState<string | null>(null), [method, setMethod] = useState<PaymentMethod | null>(null)
  const form = useForm<FormValues>({ resolver: zodResolver(schema) as never, defaultValues: { ship: { ...emptyAddress, name: user?.name ?? '', phone: user?.phone ?? '' }, same: true, bill: emptyAddress, notes: '', save: true } })
  useEffect(() => { const a = saved?.[0]; if (a && addr === null) { setAddr(a.id); form.setValue('ship', pick(a)) } }, [saved])
  const methods = opt ? ([['cod', 'Cash on delivery', 'Pay when the material arrives.'], ['manual', 'Bank transfer or UPI', 'We confirm your payment before dispatch.'], ['online', 'Pay online', 'Card, UPI or net banking.']] as [PaymentMethod, string, string][]).filter(([m]) => opt[m]) : [], chosen = method ?? methods[0]?.[0]
  const place = useMutation({
    mutationFn: async (v: FormValues) => {
      const o = await api<{ id: string }>('/orders', { method: 'POST', body: { shippingAddress: v.ship, billingAddress: v.same ? undefined : v.bill, paymentMethod: chosen, notes: v.notes || undefined, idempotencyKey: key.current, expectedTotal: cart!.totals.total } })
      if (addr === 'new' || (!saved?.length && v.save)) await api('/addresses', { method: 'POST', body: v.ship }).catch(() => {})
      return o
    },
    onSuccess: (o) => { done.current = true; for (const k of ['cart', 'orders', 'product', 'products', 'addresses']) void qc.invalidateQueries({ queryKey: [k] }); void nav(`/account/orders/${o.id}?placed=1`, { replace: true }) },
    onError: (e) => { toast.bad(e); if (e instanceof ApiError && e.status === 409) { void qc.invalidateQueries({ queryKey: ['cart'] }); if (e.code !== 'cart_changed') void nav('/cart') } },
  })
  if (!cart || !opt) return <Loading />
  if (!cart.items.length && !done.current && !place.isPending) return <div className="wrap py-16"><Empty title="Your cart is empty" action={<LinkButton to="/products">Browse materials</LinkButton>} /></div>
  const same = form.watch('same'), submit = <Button type="submit" size="lg" block busy={place.isPending} disabled={!chosen}>Place order</Button>
  return <div className="wrap pt-8 pb-24 md:pt-12 md:pb-0"><Seo title="Checkout" noindex /><h1 className="title">Checkout</h1>
    <form noValidate onSubmit={form.handleSubmit((v) => place.mutate(v))} className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-16"><div className="grid gap-10">
      <section><h2 className="mb-4 text-xl">Delivery address</h2>{saved && saved.length > 0 && <div role="radiogroup" aria-label="Saved addresses" className="mb-5 grid gap-3 sm:grid-cols-2">{saved.map((a) => <label key={a.id} className={`flex cursor-pointer gap-3 rounded-md border bg-card p-4 ${addr === a.id ? 'border-ink outline-1 outline-ink' : 'border-line-strong'}`}><input type="radio" name="addr" className="mt-0.5 size-5 shrink-0" checked={addr === a.id} onChange={() => { setAddr(a.id); form.setValue('ship', pick(a)); form.clearErrors() }} /><AddressBlock a={a} /></label>)}<label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-md border bg-card p-4 ${addr === 'new' ? 'border-ink outline-1 outline-ink' : 'border-line-strong'}`}><input type="radio" name="addr" className="size-5" checked={addr === 'new'} onChange={() => { setAddr('new'); form.setValue('ship', { ...emptyAddress, name: user?.name ?? '', phone: user?.phone ?? '' }) }} />Use a new address</label></div>}
        {(addr === 'new' || (saved && !saved.length)) && <><AddressFields form={form} prefix="ship." />{!saved?.length && <Check label="Save this address to my account" {...form.register('save')} className="mt-3" />}</>}<Check label="Billing address is the same" {...form.register('same')} className="mt-3" />{!same && <div className="mt-3"><h3 className="mb-4 text-lg">Billing address</h3><AddressFields form={form} prefix="bill." section="billing" /></div>}</section>
      <section><h2 className="mb-4 text-xl">Payment</h2>{methods.length ? <div role="radiogroup" aria-label="Payment method" className="grid gap-3">{methods.map(([m, l, h]) => <label key={m} className={`flex cursor-pointer gap-3 rounded-md border bg-card p-4 ${chosen === m ? 'border-ink outline-1 outline-ink' : 'border-line-strong'}`}><input type="radio" name="pay" className="mt-0.5 size-5" checked={chosen === m} onChange={() => setMethod(m)} /><span><span className="font-semibold">{l}</span><span className="block text-sm text-muted">{h}</span>{m === 'manual' && chosen === m && opt.manualInstructions && <span className="mt-2 block text-[.9375rem] whitespace-pre-line">{opt.manualInstructions}</span>}</span></label>)}</div> : <p className="text-muted">Online ordering is paused. Please <a className="link" href="/quotation">request a quotation</a> instead.</p>}</section>
      <Field label="Notes for delivery" optional hint="Lift access, floor, unloading times"><Textarea rows={3} {...form.register('notes')} /></Field></div>
      <aside aria-label="Order summary" className="h-fit rounded-lg bg-sand p-5 sm:p-7 lg:sticky lg:top-28"><h2 className="mb-4 text-xl">Your order</h2><ul className="tnum mb-5 grid gap-3 border-b border-line-strong pb-5 text-[.9375rem]">{cart.items.map((i) => <li key={i.id} className="flex justify-between gap-4"><span className="min-w-0">{i.productName}<span className="block text-sm text-muted">{i.slabId ? i.variantName : `${i.variantName}, ${formatStock(i.quantity, i.stockUnit)}`}</span></span><span>{i.lineTotal && formatINR(i.lineTotal)}</span></li>)}</ul><Totals t={cart.totals} inclusive={cart.pricesIncludeTax} /><div className="mt-6 hidden md:block">{submit}</div><p className="mt-4 text-sm text-muted">By ordering you accept our <a className="link" href="/terms" target="_blank">terms</a>.</p></aside>
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-4 border-t border-line bg-paper px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] md:hidden"><p className="tnum shrink-0 text-lg font-semibold">{formatINR(cart.totals.total, 0)}</p>{submit}</div></form></div>
}
