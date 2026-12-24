import { Heart } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { displayPrice, formatINR, PRICE_UNIT_LABEL } from '@showroom/shared'
import { useMe, useViewOnly, useWishlist } from '@/lib/hooks'
import type { Card } from '@/lib/types'
import { Img } from './Img'
import { CardPhoto } from './motion'

export function Price({ p, size = 'md' }: { p: Pick<Card, 'price' | 'priceUnit' | 'discountPercent'>; size?: 'md' | 'lg' }) {
  const net = p.priceUnit ? displayPrice({ price: p.price, priceUnit: p.priceUnit, discountPercent: p.discountPercent }) : null
  if (net === null) return <span className={size === 'lg' ? 'text-xl font-semibold' : 'text-[.9375rem] font-semibold'}>Price on request</span>
  return <span className="tnum flex flex-wrap items-baseline gap-x-1.5"><span className={size === 'lg' ? 'text-[1.75rem] font-semibold tracking-tight' : 'font-semibold'}>{formatINR(net)}</span><span className="text-sm text-muted">{PRICE_UNIT_LABEL[p.priceUnit!]}</span>{p.discountPercent > 0 && <s className="text-sm text-muted">{formatINR(p.price!)}</s>}</span>
}
export function WishButton({ id, name, className = '' }: { id: string; name: string; className?: string }) {
  const { user } = useMe(), w = useWishlist(), nav = useNavigate(), loc = useLocation(), on = w.has(id), view = useViewOnly()
  if (view) return null
  return <button type="button" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Save'} ${name} ${on ? 'from' : 'to'} wishlist`} onClick={() => (user ? w.toggle.mutate({ id, on: !on }) : nav('/login', { state: { from: loc.pathname + loc.search } }))} className={`grid size-11 place-items-center ${className}`}><Heart className={`size-5 transition-colors ${on ? 'fill-clay text-clay' : ''}`} strokeWidth={1.75} /></button>
}
export function ProductCard({ p, eager, priority, sizes = '(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 46vw' }: { p: Card; eager?: boolean; /** Fetched first. Follows `eager` unless set. */ priority?: boolean; sizes?: string }) {
  const tag = p.discountPercent > 0 ? `${p.discountPercent}% off` : p.isNewArrival ? 'New' : null
  const onRequest = displayPrice({ price: p.price, priceUnit: p.priceUnit ?? 'quote', discountPercent: p.discountPercent }) === null
  // Only what the stock record says: a count for slabs, which are seen one by one, and none for the rest.
  const stock = p.available <= 0 ? null : p.tracksSlabs ? `${p.available} ${p.available === 1 ? 'slab' : 'slabs'} to view` : onRequest ? null : 'In stock'
  return <article className="product-card group relative flex h-full min-w-0 flex-col">
    <CardPhoto className="ring-1 ring-inset ring-line"><Img image={p.image} alt={p.name} ratio={4 / 5} sizes={sizes} eager={eager} priority={priority} soft caption="No photo yet" className="w-full" />
      {tag && <span className="absolute top-2 left-2 rounded-sm bg-paper px-2 py-0.5 text-xs font-semibold">{tag}</span>}
      {p.available <= 0 && p.priceUnit !== 'quote' && <span className="absolute inset-x-0 bottom-0 bg-ink/85 py-1.5 text-center text-xs font-medium text-white">Out of stock</span>}</CardPhoto>
    <WishButton id={p.id} name={p.name} className="absolute top-0.5 right-0.5 z-10 [&>svg]:rounded-full [&>svg]:bg-paper [&>svg]:p-[3px] [&>svg]:size-7" />
    <h3 className="mt-3 text-base leading-snug sm:text-lg md:text-xl"><Link to={`/product/${p.slug}`} className="after:absolute after:inset-0"><span className="card-name" data-name={p.name}>{p.name}</span></Link></h3>
    <p className="mt-1 mb-2 text-xs leading-normal text-muted sm:text-sm">{p.category}</p>
    <div className="mt-auto min-w-0"><Price p={p} />{stock && <p className="mt-1 flex items-center gap-1.5 text-sm text-ok-deep"><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-ok" />{stock}</p>}</div>
  </article>
}
export const GRID = 'grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-4 md:grid-cols-3 md:gap-x-6 md:gap-y-10 xl:grid-cols-4'
export { CardBones as CardSkeletons } from './Bones'
