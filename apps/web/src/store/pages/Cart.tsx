import { ShoppingBag } from 'lucide-react'
import { Link } from 'react-router'
import { formatINR, formatStock } from '@showroom/shared'
import { Img } from '@/components/Img'
import { Seo } from '@/components/Seo'
import { Totals } from '@/components/Totals'
import { btn, Empty, ErrorBox, LinkButton, Loading, Stepper } from '@/components/ui'
import { useCart, useCartActions } from '@/lib/hooks'
export default function Cart() {
  const { data, error, refetch } = useCart(), { set, remove } = useCartActions()
  if (error) return <div className="wrap py-16"><ErrorBox error={error} retry={() => void refetch()} /></div>
  if (!data) return <Loading />
  const blocked = data.items.some((i) => i.issue)
  const go = blocked ? <button type="button" disabled className={btn({ size: 'lg', block: true })}>Fix items to continue</button> : <LinkButton to="/checkout" size="lg" block>Checkout</LinkButton>
  return <div className="wrap pt-8 pb-24 md:pt-12 md:pb-0"><Seo title="Cart" noindex /><h1 className="title">Cart</h1>
    {!data.items.length ? <div className="mt-8"><Empty icon={<ShoppingBag className="size-8" strokeWidth={1.25} />} title="Your cart is empty" body="Add tiles by the box, or pick a slab and we will hold it at checkout." action={<LinkButton to="/products">Browse materials</LinkButton>} /></div> : <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
      <ul className="divide-y divide-line border-y border-line">{data.items.map((i) => <li key={i.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4 py-5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6"><Link to={`/product/${i.slug}`}><Img image={i.image} alt={i.productName} ratio={1} sizes="112px" className="w-full rounded-lg" /></Link>
        <div><div className="flex justify-between gap-4"><div className="min-w-0"><Link to={`/product/${i.slug}`} className="font-semibold hover:underline">{i.productName}</Link><p className="text-sm text-muted">{i.variantName}</p></div><p className="tnum shrink-0 font-semibold">{i.lineTotal ? formatINR(i.lineTotal) : '–'}</p></div>{i.issue && <p role="alert" className="mt-2 text-sm font-medium text-bad-deep">{i.issue}</p>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">{i.slabId ? <span className="text-sm text-muted">1 slab{i.coverageSqft && `, ${Number(i.coverageSqft).toFixed(1)} sq ft`}</span> : <div className="flex items-center gap-3"><Stepper value={i.quantity} max={Math.max(1, Math.floor(i.available))} disabled={set.isPending} onChange={(quantity) => set.mutate({ id: i.id, quantity })} label={`Quantity of ${i.productName}`} /><span className="tnum hidden text-sm text-muted sm:inline">{formatStock(i.quantity, i.stockUnit)}{i.coverageSqft && `, ${(i.coverageSqft * i.quantity).toFixed(1)} sq ft`}</span></div>}<button type="button" disabled={remove.isPending} onClick={() => remove.mutate(i.id)} className="link min-h-11 px-1 text-sm">Remove</button></div></div></li>)}</ul>
      <aside aria-label="Summary" className="h-fit rounded-lg bg-sand p-5 sm:p-7 lg:sticky lg:top-28"><Totals t={data.totals} inclusive={data.pricesIncludeTax} /><div className="mt-6 hidden md:block">{go}</div><p className="mt-4 text-sm text-muted">Stock is held for you when you place the order.</p></aside></div>}
    {data.items.length > 0 && <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-4 border-t border-line bg-paper px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] md:hidden"><p className="tnum shrink-0 text-lg font-semibold">{formatINR(data.totals.total, 0)}</p>{go}</div>}</div>
}
