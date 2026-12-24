import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, Info, MessageCircle, Phone, ZoomIn } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { z } from 'zod'
import { formatINR, formatStock, fromPaise, stockUnitPricePaise, STOCK_UNIT_LABEL } from '@showroom/shared'
import { Bone, Waiting } from '@/components/Bones'
import { Img } from '@/components/Img'
import { GRID, Price, ProductCard, WishButton } from '@/components/ProductCard'
import { AnimatedText, Stagger, still } from '@/components/motion'
import type { ViewerProps } from '@/components/PhotoViewer'
import { Seo } from '@/components/Seo'
import { TileCalculator } from '@/components/TileCalculator'
import { Badge, btn, Button, Empty, ErrorBox, Field, Input, LinkButton, Modal, Rating, Select, Stepper, Textarea } from '@/components/ui'
import { api, ApiError } from '@/lib/api'
import { useHidesChat } from '@/lib/hides-chat'
import { formatDate, toast, useCartActions, useMe, useQuoteList, useSettings, useTrack, useViewOnly } from '@/lib/hooks'
import type { Card, Image, Page, Product, Slab, Variant } from '@/lib/types'
import { telLink, waLink } from '../Layout'

type Module = typeof import('@/components/PhotoViewer')
let viewer: Module | undefined, coming: Promise<Module> | undefined
/** Fetched on the first press, so it is usually here by the time the finger lifts. A failed fetch is tried again next time. */
const fetchViewer = () => (coming ??= import('@/components/PhotoViewer').then((m) => (viewer = m), (e) => { coming = undefined; throw e }))
const warm = () => { fetchViewer().catch(() => {}) }
/** If the viewer's code cannot be had, the plain dialog shows the same photo, words and links. */
function Viewer(p: ViewerProps) {
  const [mod, setMod] = useState<Module | 'plain' | undefined>(viewer), shot = p.shots[p.index]!
  useEffect(() => { if (mod) return; const late = setTimeout(() => setMod('plain'), 2500), set = (m: Module | 'plain') => { clearTimeout(late); setMod((x) => x ?? m) }; fetchViewer().then(set, () => set('plain')); return () => clearTimeout(late) }, [mod])
  if (!mod) return null
  if (mod !== 'plain') return <mod.PhotoViewer {...p} />
  return <Modal open onClose={p.onClose} title={shot.title} side="wide"><div className="-m-5 bg-ink text-white"><Img image={shot.image} alt={shot.alt} sizes="(min-width: 768px) 960px, 100vw" fit="contain" className="max-h-[60dvh] w-full" />{(shot.lines || shot.actions) && <div className="tnum p-5">{shot.lines?.map((x) => <p key={x}>{x}</p>)}{shot.price && <p className="font-semibold">{shot.price} {shot.note && <span className="text-sm font-normal">{shot.note}</span>}</p>}{shot.badge}{shot.actions && <div className="mt-3 flex flex-wrap gap-2 *:flex-auto *:whitespace-nowrap">{shot.actions}</div>}</div>}</div></Modal>
}
/** The open photo is a step in the history, kept in the router's state, so Back closes it and Forward shows it again. `at` is a photo's number or a slab's id. */
type Open = { kind: 'photo' | 'slab'; at: string }
const openIn = (state: unknown) => (state as { viewer?: Open } | null)?.viewer
const withSlab = (search: string, id?: string) => { const q = new URLSearchParams(search); if (id) q.set('slab', id); else q.delete('slab'); return `?${q}` }
function useViewer(kind: Open['kind'], onClosed?: (at: string) => void) {
  const loc = useLocation(), nav = useNavigate(), now = openIn(loc.state), at = now?.kind === kind ? now.at : undefined
  /** What it was opened from: the picture it grows out of, the control that gets the focus back, and where that stood. */
  const opener = useRef<{ from?: ViewerProps['from']; by: HTMLElement | null; top: number }>(null), busy = useRef(false), last = useRef<string>(undefined)
  useEffect(() => { busy.current = false }, [loc.key])
  useEffect(() => {
    if (at !== undefined) { last.current = at; return }
    if (last.current === undefined) return
    const o = opener.current; onClosed?.(last.current); last.current = undefined; opener.current = null
    // Once the dialog is gone: nothing behind an open one can take the focus. The page may have changed height meanwhile.
    if (o?.by) setTimeout(() => { const move = o.by!.getBoundingClientRect().top - o.top; if (Math.abs(move) > 1) scrollBy({ top: move, behavior: 'instant' }); o.by!.focus({ preventScroll: true }) })
  }, [at])
  const go = (at: string, replace: boolean, slab?: string) => nav({ pathname: loc.pathname, search: slab ? withSlab(loc.search, slab) : loc.search, hash: loc.hash }, { replace, preventScrollReset: true, state: { ...(loc.state as object | null), viewer: { kind, at } } })
  return {
    at, from: opener.current?.from,
    show: (at: string, photo: Element | null | undefined, by: HTMLElement | null, slab?: string) => {
      if (busy.current || now) return
      const img = photo?.querySelector('img'); busy.current = true
      opener.current = { by, top: by?.getBoundingClientRect().top ?? 0, from: img?.complete ? { rect: img.getBoundingClientRect(), src: img.currentSrc || img.src } : undefined }; void go(at, false, slab)
    },
    move: (at: string, slab?: string) => { if (!busy.current) void go(at, true, slab) },
    close: () => {
      if (busy.current || !now) return
      busy.current = true
      // Nothing to go back to: the open photo is the first page of this tab.
      if (history.state?.idx) void nav(-1); else void nav({ pathname: loc.pathname, search: loc.search, hash: loc.hash }, { replace: true, preventScrollReset: true })
    },
  }
}
const feet = (mm: number) => (mm / 304.8).toFixed(1)
/** Width and height in both measures, then the area. */
const slabSize = (x: Slab) => `${x.lengthMm} × ${x.widthMm} × ${x.thicknessMm} mm (${feet(x.lengthMm)} × ${feet(x.widthMm)} ft), ${x.areaSqft.toFixed(1)} sq ft`
const taxNote = (rate: number, included?: boolean) => (included ? 'Includes GST' : `Plus ${rate}% GST`)
const glide = () => (still() ? 'auto' : 'smooth') as ScrollBehavior
const goTo = (id: string) => { const el = document.getElementById(id), h = el?.querySelector<HTMLElement>('h2'); el?.scrollIntoView({ behavior: glide() }); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) } }

const PHOTO = 'w-full max-lg:!aspect-[5/4]'
function Gallery({ images, name, slab }: { images: Image[]; name: string; slab?: string }) {
  const [i, setI] = useState(0), rail = useRef<HTMLDivElement>(null), larger = useRef<HTMLButtonElement>(null), many = images.length > 1
  const go = (n: number, behavior = glide()) => { const el = rail.current; el?.scrollTo({ left: n * el.clientWidth, behavior }) }
  const view = useViewer('photo', (at) => go(Number(at), 'instant')), at = Number(view.at), open = () => view.show(String(i), rail.current?.children[i], larger.current)
  // Another slab was chosen: its photo is the first.
  useEffect(() => { go(0, 'instant') }, [slab])
  if (!images.length) return <Img alt={name} ratio={1} sizes="50vw" className={`rounded-lg ${PHOTO}`} />
  const arrow = 'absolute top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-md bg-paper aria-disabled:opacity-40 md:grid'
  return <div className="lg:sticky lg:top-24"><div className="relative -mx-4 md:mx-0"><div ref={rail} onPointerDown={warm} onClick={open} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="scroller cursor-zoom-in !snap-mandatory [scroll-snap-type:x_mandatory] md:rounded-sm" tabIndex={0} role="group" aria-label={`${name} photographs`}>{images.map((im, n) => <div key={im.url} className="w-full shrink-0 snap-center"><Img image={im} alt={im.alt || `${name}, photo ${n + 1}`} ratio={1} sizes="(min-width: 1024px) 52vw, 100vw" eager={n === 0} className={PHOTO} /></div>)}</div>
    {many && <><button type="button" aria-label="Previous photo" aria-disabled={i === 0} onClick={() => go(Math.max(0, i - 1))} className={`${arrow} left-3`}><ChevronLeft aria-hidden className="size-5" /></button><button type="button" aria-label="Next photo" aria-disabled={i === images.length - 1} onClick={() => go(Math.min(images.length - 1, i + 1))} className={`${arrow} right-3`}><ChevronRight aria-hidden className="size-5" /></button></>}
    <button ref={larger} type="button" onPointerDown={warm} onClick={open} aria-label="View larger" className="absolute right-3 bottom-3 grid size-11 place-items-center rounded-md bg-paper"><ZoomIn aria-hidden className="size-5" /></button>{many && <span aria-hidden className="tnum absolute bottom-3 left-3 rounded-sm bg-paper px-2 py-1 text-sm font-medium md:hidden">{i + 1} / {images.length}</span>}</div>
    {many && <div className="scroller mt-3 hidden gap-3 p-1 md:flex">{images.map((im, n) => <button key={im.url} type="button" aria-label={`Photo ${n + 1}`} aria-current={n === i} onClick={() => go(n)} className={`relative w-20 shrink-0 rounded-sm transition-transform duration-150 active:scale-95 ${n === i ? '' : 'opacity-70 hover:opacity-100'}`}><Img image={im} alt="" ratio={1} sizes="80px" className="w-full rounded-lg" />{n === i && <i aria-hidden className="pop absolute inset-0 rounded-lg outline-2 outline-offset-1 outline-ink" />}</button>)}</div>}
    {images[at] && <Viewer shots={images.map((im, n) => ({ image: im, alt: im.alt || `${name}, photo ${n + 1}`, title: name }))} index={at} from={view.from} onIndex={(n) => view.move(String(n))} onClose={view.close} />}</div>
}
const onDark = 'btn inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-white/50 px-5 text-[.9375rem] font-semibold hover:border-white'
function Slabs({ p, selected, onSelect, onLook }: { p: Product; selected?: Slab; onLook: (id: string) => void; onSelect: (s: Slab) => void }) {
  const list = useRef<HTMLDivElement>(null), look = useViewOnly(), s = useSettings(), b = s?.business, t = s?.site.product, { slabs, name } = p
  // Where nothing can be ordered, looking at a slab is choosing it, so its address can be shared.
  const view = useViewer('slab'), at = slabs.findIndex((x) => x.id === view.at), show = (x: Slab, by: HTMLElement) => view.show(x.id, by.closest('li'), by, look ? x.id : undefined), tax = taxNote(p.taxRate, s?.checkout.pricesIncludeTax)
  useHidesChat(list)
  const actions = (x: Slab) => { const sku = p.variants.find((v) => v.id === x.variantId)?.sku ?? p.sku
    if (!look) return x.status === 'available' && <button type="button" className={btn({ variant: 'light' })} onClick={() => { onSelect(x); view.close() }}>Select this slab</button>
    return (b?.whatsapp || b?.phone) && <>{b.whatsapp && <a className={btn({ variant: 'light' })} target="_blank" rel="noreferrer" href={waLink(b.whatsapp, `Hello, I have a question about ${name}, slab ${x.slabNumber} (${sku}).`)}><MessageCircle aria-hidden className="size-5" />WhatsApp about this slab</a>}{b.phone && <a className={onDark} href={telLink(b.phone)}><Phone aria-hidden className="size-5" />{callText(b.contactPerson)}</a>}</> }
  return <section id="slabs" className="wrap mt-16 md:mt-24"><AnimatedText className="title outline-none" text={t?.slabsTitle} /><p className="mt-3 max-w-2xl text-muted">{t?.slabsBody}</p>
    <div ref={list}><Stagger as="ul" className="mt-7 grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{slabs.map((x) => { const on = selected?.id === x.id, free = x.status === 'available'; return <li key={x.id}><button type="button" onPointerDown={warm} onClick={(e) => show(x, e.currentTarget)} aria-label={`Enlarge slab ${x.slabNumber}`} className={`card-photo block w-full cursor-zoom-in overflow-hidden rounded-lg ${free ? '' : 'opacity-60'} ${on ? 'outline-3 outline-offset-2 outline-clay' : ''}`}><Img image={x.image} alt={`${name}, slab ${x.slabNumber}`} ratio={1.6} sizes="(min-width: 1024px) 30vw, (min-width: 480px) 48vw, 100vw" soft className="w-full" /></button><div className="mt-3 flex items-start justify-between gap-3"><div className="tnum min-w-0"><p className="font-semibold">{x.slabNumber}</p><p className="text-sm text-muted">{slabSize(x)}</p><p className="mt-1 font-semibold">{formatINR(x.sellingPrice, 0)} <span className="text-sm font-normal text-muted">for the whole slab. {tax}</span></p></div>{free ? look ? <Button size="sm" variant="quiet" className="pointer-coarse:!min-h-11" aria-label={`View slab ${x.slabNumber}`} onPointerDown={warm} onClick={(e) => show(x, e.currentTarget)}>View</Button> : <Button size="sm" className="pointer-coarse:!min-h-11" variant={on ? 'primary' : 'quiet'} aria-pressed={on} onClick={() => onSelect(x)}>{on ? 'Selected' : 'Select'}</Button> : <Badge tone="warn">Reserved</Badge>}</div></li> })}</Stagger></div>
    {at >= 0 && <Viewer shots={slabs.map((x) => ({ image: x.image, alt: `${name}, slab ${x.slabNumber}`, title: `Slab ${x.slabNumber}`, lines: [slabSize(x)], price: formatINR(x.sellingPrice, 0), note: `for the whole slab. ${tax}`, badge: x.status !== 'available' && <span className="inline-flex rounded-sm bg-paper"><Badge tone="warn">Reserved</Badge></span>, actions: actions(x) }))} index={at} from={view.from} onIndex={(n) => { const { id } = slabs[n]!; if (look) onLook(id); view.move(id, look ? id : undefined) }} onClose={view.close} />}</section>
}
const callText = (person?: string) => <span className="truncate">{person ? `Call ${person}` : 'Call the shop'}</span>
/** View-only: WhatsApp first, then a call, then the way to the slabs or the calculator. */
function Contact({ about, slabs, boxes }: { about: string; slabs: boolean; boxes: boolean }) {
  const s = useSettings(), b = s?.business, ref = useRef<HTMLDivElement>(null), ask = s?.site.product.askLabel || 'Ask', more = slabs || boxes, wide = 'col-span-full', half = `${btn({ variant: 'quiet' })} min-w-0 !px-3`
  useHidesChat(ref)
  return <div ref={ref} className="product-acts mt-4 lg:max-w-md">
    {b?.whatsapp ? <a className={`${btn({ size: 'lg' })} ${wide} !px-3`} target="_blank" rel="noreferrer" href={waLink(b.whatsapp, `Hello, I have a question about ${about}.`)}><MessageCircle aria-hidden className="size-5 shrink-0" />{ask} on WhatsApp</a> : <LinkButton size="lg" className={wide} to={`/contact?about=${encodeURIComponent(about)}`}>{ask}</LinkButton>}
    {b?.phone && <a className={`${half} ${more ? '' : wide}`} href={telLink(b.phone)}><Phone aria-hidden className="size-5 shrink-0" />{callText(b.contactPerson)}</a>}
    {more && <button type="button" className={`${half} ${b?.phone ? '' : wide}`} onClick={() => goTo(slabs ? 'slabs' : 'boxes')}>{slabs ? 'See the slabs' : 'Work out boxes'}</button>}</div>
}
const COLUMNS = 'lg:mt-2 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14'
/** The page's shape while it loads. If the visitor tapped a card, its photo, name and price are already here. */
function ProductBones({ card }: { card?: Card }) {
  return <div className="wrap lg:pt-4"><div className="flex min-h-11 items-center">{card ? <Link className="flex min-h-11 items-center text-sm text-muted" to={`/category/${card.categorySlug}`}>{card.category}</Link> : <Bone className="h-4 w-40" />}</div>
    <div className={COLUMNS}><div className="-mx-4 md:mx-0">{card ? <Img image={card.image} alt={card.name} ratio={1} sizes="(min-width: 1024px) 52vw, 100vw" eager className={PHOTO} /> : <Bone className="aspect-5/4 lg:aspect-square" />}</div>
      <div className="pt-4 lg:pt-0">{card ? <>{card.brand && <p className="text-[.9375rem] text-muted">{card.brand}</p>}<h1 className="title mt-0.5">{card.name}</h1><div className="mt-3"><Price p={card} size="lg" /></div></> : <><Bone className="h-4 w-24" /><Bone i={1} className="mt-2 h-9 w-3/4 md:h-13" /><Bone i={1} className="mt-4 h-8 w-1/2" /></>}
        <Waiting><Bone i={2} className="mt-3 h-4 w-28" /><Bone i={2} className="mt-5 h-13 !rounded-md lg:max-w-md" /><div className="mt-2 grid grid-cols-2 gap-2 lg:max-w-md"><Bone i={3} className="h-12 !rounded-md" /><Bone i={3} className="h-12 !rounded-md" /></div><div className="mt-8 grid gap-px">{[0, 1, 2, 3, 4].map((n) => <Bone key={n} i={n} className="h-12" />)}</div></Waiting></div></div></div>
}
const reviewForm = z.object({ rating: z.string(), title: z.string().max(120), body: z.string().trim().min(10, 'Please write at least 10 characters') })
function Reviews({ p }: { p: Product }) {
  const { user } = useMe(), look = useViewOnly(), [open, setOpen] = useState(false), f = useForm({ resolver: zodResolver(reviewForm), defaultValues: { rating: '5', title: '', body: '' } })
  const send = useMutation({ mutationFn: (v: z.infer<typeof reviewForm>) => api(`/products/${p.slug}/reviews`, { method: 'POST', body: { ...v, rating: Number(v.rating) } }), onSuccess: () => { setOpen(false); f.reset(); toast.ok('Thank you. Your review will appear once we have checked it.') }, onError: toast.bad })
  if (look && !p.reviews.length) return null
  return <section className="wrap mt-16 md:mt-24"><div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="title">Reviews</h2>{p.rating !== null && <p className="mt-2 flex items-center gap-2"><Rating value={p.rating} />{p.rating} from {p.reviewCount}</p>}</div>{look ? null : user ? <Button variant="quiet" onClick={() => setOpen(true)}>Write a review</Button> : <LinkButton variant="quiet" to="/login" state={{ from: `/product/${p.slug}` }}>Sign in to review</LinkButton>}</div>
    {p.reviews.length ? <ul className="mt-6 divide-y divide-line border-y border-line">{p.reviews.map((r) => <li key={r.id} className="py-5"><div className="flex flex-wrap items-center gap-x-3"><Rating value={r.rating} /><span className="font-medium">{r.author}</span>{r.verified && <Badge tone="ok">Bought here</Badge>}<span className="text-sm text-muted">{formatDate(r.createdAt)}</span></div>{r.title && <p className="mt-2 font-semibold">{r.title}</p>}<p className="mt-1 max-w-3xl">{r.body}</p></li>)}</ul> : <p className="mt-4 text-muted">No reviews yet.</p>}
    <Modal open={open} onClose={() => setOpen(false)} title={`Review ${p.name}`} footer={<Button type="submit" form="review" busy={send.isPending}>Send review</Button>}><form id="review" noValidate className="grid gap-4" onSubmit={f.handleSubmit((v) => send.mutate(v))}><Field label="Rating"><Select {...f.register('rating')}>{['5 Excellent', '4 Good', '3 Fine', '2 Poor', '1 Bad'].map((x) => <option key={x} value={x[0]}>{x}</option>)}</Select></Field><Field label="Headline" optional><Input {...f.register('title')} /></Field><Field label="Your review" error={f.formState.errors.body?.message}><Textarea {...f.register('body')} /></Field></form></Modal></section>
}
export default function ProductPage() {
  const { slug } = useParams(), [sp] = useSearchParams(), s = useSettings(), look = useViewOnly(), { add } = useCartActions(), addQuote = useQuoteList((x) => x.add), qc = useQueryClient(), /** The name was on screen before the page loaded, so it does not enter twice. */ early = useRef<string>(undefined)
  const { data: p, error, refetch } = useQuery({ queryKey: ['product', slug], queryFn: () => api<Product>(`/products/${slug}`) })
  useTrack('product', p?.slug)
  const [variantId, setVariant] = useState<string>(), [slabId, setSlab] = useState<string | undefined>(sp.get('slab') ?? undefined), [qty, setQty] = useState(1)
  const loc = useLocation(), nav = useNavigate(), wanted = sp.get('slab') ?? undefined, inViewer = !!openIn(loc.state), before = useRef({ slug, inViewer })
  const rewrite = (id?: string) => { void nav({ pathname: loc.pathname, search: withSlab(loc.search, id), hash: loc.hash }, { replace: true, preventScrollReset: true, state: loc.state }) }
  // The address and the chosen slab agree. The step under a closed viewer still names the slab from before it opened, so that one is rewritten.
  useEffect(() => {
    const b = before.current; before.current = { slug, inViewer }
    if (b.slug !== slug) { setVariant(undefined); setQty(1); setSlab(wanted) } else if (b.inViewer && !inViewer && slabId !== wanted) rewrite(slabId); else if (!(b.inViewer && inViewer)) setSlab(wanted) // Moving inside the viewer sets the slab at once.
  }, [slug, loc.key])
  const choose = (id?: string) => { setSlab(id); if (!inViewer) rewrite(id) }
  if (error) return <div className="wrap py-16">{error instanceof ApiError && error.status === 404 ? <Empty title="This product is no longer listed" action={<LinkButton to="/products">See all products</LinkButton>} /> : <ErrorBox error={error} retry={() => void refetch()} />}</div>
  if (!p) {
    const card = qc.getQueriesData<Page<Card>>({ queryKey: ['products'] }).flatMap(([, d]) => d?.items ?? []).find((x) => x.slug === slug)
    if (card) early.current = card.slug
    return <ProductBones card={card} />
  }
  const slab = p.slabs.find((x) => x.id === slabId && (look || x.status === 'available')), v = p.variants.find((x) => x.id === slab?.variantId) ?? p.variants.find((x) => x.id === variantId) ?? p.variants.find((x) => x.available > 0) ?? p.variants[0]
  if (!v) return <div className="wrap py-16"><Empty title="This product is not on sale right now" action={<LinkButton to="/products">See all products</LinkButton>} /></div>
  const unit = stockUnitPricePaise(v), quoteOnly = v.priceUnit === 'quote', noun = STOCK_UNIT_LABEL[v.stockUnit], areaPriced = v.priceUnit === 'sqft' || v.priceUnit === 'sqm'
  const canCalc = !p.tracksSlabs && !!(v.lengthMm && v.widthMm && v.piecesPerUnit), max = Math.max(1, Math.floor(v.available)), total = slab ? Number(slab.sellingPrice) : unit === null ? null : (unit * qty) / 100
  const inStock = p.tracksSlabs ? p.slabs.some((x) => x.status === 'available') : v.available > 0
  const buy = (n = qty) => add.mutate({ variantId: v.id, slabId: slab?.id, quantity: p.tracksSlabs ? 1 : n })
  const quote = (n = qty) => addQuote({ variantId: v.id, slabId: slab?.id, name: p.name, detail: slab ? `${v.name}, slab ${slab.slabNumber}` : v.name, image: slab?.image?.url ?? p.images[0]?.url ?? null, unit: noun[1], quantity: slab ? 1 : n })
  const toSlabs = () => goTo('slabs')
  const main = p.tracksSlabs && !slab ? <Button size="lg" block onClick={toSlabs} disabled={!inStock}>{inStock ? 'Choose a slab' : 'No slabs in stock'}</Button> : quoteOnly ? <Button size="lg" block onClick={() => quote()}>Add to quotation</Button> : <Button size="lg" block busy={add.isPending} disabled={!inStock} onClick={() => buy()}>{inStock ? 'Add to cart' : 'Out of stock'}</Button>
  const facts = [...([['Material', p.material], ['Colour', v.colour ?? p.colour], ['Finish', v.finish ?? p.finish], ['Size', v.size], ['Thickness', v.thickness], ['Design', v.design], ['Packaging', v.packaging], ['Coverage', v.coverageSqft && !p.tracksSlabs ? `${v.coverageSqft} sq ft per ${noun[0]}` : null], ['Weight', v.weightKg ? `${v.weightKg} kg` : null], ['SKU', v.sku]] as [string, string | null][]).filter(([, x]) => x), ...p.specifications.map((x) => [x.name, x.value] as [string, string])]
  const subject = `${p.name}${slab ? `, slab ${slab.slabNumber}` : ''} (${v.sku})`, askHref = waLink(s?.business.whatsapp ?? '', `Hello, I have a question about ${subject}.`), tax = taxNote(p.taxRate, s?.checkout.pricesIncludeTax)
  const photos = slab?.image ? [{ ...slab.image, alt: `${p.name}, slab ${slab.slabNumber}` }, ...p.images.filter((x) => x.url !== slab.image!.url)] : p.images
  const about = <p className={`${look ? 'mt-6' : 'mt-3'} text-muted md:text-lg`}>{p.shortDescription}</p>
  const price = <div className={look ? 'mt-3' : 'mt-5'}><div key={v.id} className={variantId ? 'rise' : ''}><Price p={v} size="lg" /></div>{!quoteOnly && <p className="tnum mt-1 text-sm text-muted">{areaPriced && unit !== null && !p.tracksSlabs && `${formatINR(fromPaise(unit))} per ${noun[0]}. `}{tax}</p>}</div>
  const options = p.variants.length > 1 && <fieldset className={look ? 'mt-4' : 'mt-6'}><legend className="mb-2 font-medium">Options</legend><div className="flex flex-wrap gap-2">{p.variants.map((x) => <label key={x.id} className={`relative flex min-h-12 cursor-pointer items-center rounded-md border px-4 transition-transform duration-150 active:scale-[.97] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-clay-deep ${x.id === v.id ? 'border-ink bg-ink text-white' : 'border-line-strong bg-card hover:border-ink'} ${x.available <= 0 && x.priceUnit !== 'quote' ? 'line-through decoration-1 opacity-70' : ''}`}><input type="radio" name="variant" className="sr-only" checked={x.id === v.id} onChange={() => { setVariant(x.id); setQty(1); if (slab) choose() }} />{x.name}</label>)}</div></fieldset>
  const chosen = look && slab && <div className="mt-2 flex items-center justify-between gap-3"><div className="tnum min-w-0"><p className="font-semibold">Slab {slab.slabNumber}{slab.status !== 'available' && <> <Badge tone="warn">Reserved</Badge></>}</p><p className="text-sm text-muted">{slabSize(slab)}</p><p className="font-semibold">{formatINR(slab.sellingPrice, 0)} <span className="text-sm font-normal text-muted">for the whole slab. {tax}</span></p></div><Button size="sm" variant="ghost" className="shrink-0 pointer-coarse:!min-h-11" onClick={toSlabs}>Change</Button></div>
  const stock = !quoteOnly && <p className={`${look ? 'mt-2' : 'mt-6'} flex items-center gap-2 font-medium ${inStock ? 'text-ok-deep' : 'text-bad-deep'}`}><span aria-hidden className={`relative size-2 rounded-full ${inStock ? 'bg-ok' : 'bg-bad'}`}>{inStock && <i className="ping-once absolute inset-0 rounded-full bg-ok" />}</span>{!inStock ? 'Out of stock' : p.tracksSlabs ? `${formatStock(p.slabs.filter((x) => x.status === 'available').length, 'slab')} available` : v.available <= 10 ? `Only ${formatStock(v.available, v.stockUnit)} left` : 'In stock'}</p>
  return <div className={look ? '' : 'pb-24 [--dock:4.75rem] md:pb-0'}><Seo title={p.seoTitle ?? p.name} description={p.seoDescription ?? p.shortDescription} image={p.images[0]?.url} />
    <div className="wrap lg:pt-4"><nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-muted"><Link className="flex min-h-11 items-center hover:text-ink" to={`/category/${p.category.slug}`}>{p.category.name}</Link><ChevronRight aria-hidden className="size-3.5" /><span className="truncate">{p.name}</span></nav>
      <div className={COLUMNS}><Gallery key={p.id} images={photos} name={p.name} slab={slab?.id} />
        <div className="pt-4 lg:pt-0"><div className="flex items-start justify-between gap-2"><div>{p.brand && <Link to={`/products?brand=${p.brand.slug}`} className="-my-2.5 flex min-h-11 w-fit items-center text-[.9375rem] text-muted hover:text-ink">{p.brand.name}</Link>}{early.current === p.slug ? <h1 className="title mt-0.5">{p.name}</h1> : <AnimatedText as="h1" className="title mt-0.5" text={p.name} />}</div><WishButton id={p.id} name={p.name} className="-mr-2.5 shrink-0" /></div>
          {look ? <>{price}{chosen || stock}{options}<Contact about={subject} slabs={p.tracksSlabs && inStock} boxes={canCalc} />{about}</> : <>{about}{price}{options}{stock}
          {slab && <div className="mt-4 flex items-center gap-4 rounded-md border border-line bg-card p-3"><Img image={slab.image} alt="" ratio={1.4} sizes="96px" className="w-24 rounded-sm" /><div className="tnum min-w-0 flex-1"><p className="font-semibold">Slab {slab.slabNumber}</p><p className="text-sm text-muted">{slabSize(slab)}</p><p className="text-sm">{formatINR(slab.sellingPrice, 0)} for the whole slab. {tax}</p></div><Button size="sm" variant="ghost" onClick={toSlabs}>Change</Button></div>}
          {!p.tracksSlabs && (inStock || quoteOnly) && <div className="mt-5 flex flex-wrap items-center gap-4"><Stepper value={qty} onChange={setQty} max={quoteOnly ? undefined : max} label={`Quantity in ${noun[1]}`} /><span className="tnum text-[.9375rem] text-muted">{noun[qty === 1 ? 0 : 1]}{v.coverageSqft ? `, covers ${(v.coverageSqft * qty).toFixed(1)} sq ft` : ''}</span></div>}
          <div className="mt-6 grid gap-3"><div className="hidden md:block">{main}</div>{!quoteOnly && (!p.tracksSlabs || slab) && <Button size="lg" block variant="secondary" onClick={() => quote()}>Add to quotation</Button>}</div>
          {s?.business.whatsapp && <a className="mt-4 inline-flex min-h-11 items-center gap-2 font-medium" target="_blank" rel="noreferrer" href={askHref}><MessageCircle className="size-5" />{s.site.product.askLabel || 'Ask'} on WhatsApp</a>}</>}
          <dl className="mt-8 border-t border-line">{facts.map(([k, x]) => <div key={k} className="grid grid-cols-[min(8.5rem,40%)_minmax(0,1fr)] gap-4 border-b border-line py-3 text-[.9375rem]"><dt className="text-muted [overflow-wrap:anywhere]">{k}</dt><dd className="[overflow-wrap:anywhere]">{x}</dd></div>)}</dl>
          {p.description && <p className="mt-6 whitespace-pre-line">{p.description}</p>}</div></div></div>
    {p.tracksSlabs && p.slabs.length > 0 && <Slabs p={p} selected={slab} onLook={setSlab} onSelect={(x) => { choose(x.id); toast.ok(`Slab ${x.slabNumber} selected`) }} />}
    {canCalc && <section id="boxes" className="wrap mt-16 md:mt-24"><AnimatedText className="title mb-7 outline-none" text={s?.site.product.calculatorTitle} /><TileCalculator variant={v} name={p.name} taxRate={p.taxRate} taxIncluded={s?.checkout.pricesIncludeTax}>{(boxes) => boxes && (look ? <p className={`flex items-start gap-2 text-[.9375rem] ${boxes <= v.available ? 'text-ok-deep' : 'text-warn-deep'}`}>{boxes <= v.available ? <Check aria-hidden className="mt-0.5 size-5 shrink-0" /> : <Info aria-hidden className="mt-0.5 size-5 shrink-0" />}<span>{boxes <= v.available ? 'We have enough in stock now.' : v.available > 0 ? `We have ${v.available} in stock now. Ask us about the full quantity.` : 'Out of stock now. Ask us when more is due.'}</span></p> : <div className="grid gap-2 sm:grid-cols-2">{boxes <= v.available ? <Button busy={add.isPending} onClick={() => buy(boxes)}>Add {formatStock(boxes, 'box')} to cart</Button> : <p className="self-center text-[.9375rem] text-warn-deep">{v.available > 0 ? `We have ${v.available} in stock now.` : 'Out of stock now.'} Ask us about the full quantity.</p>}<Button variant="secondary" onClick={() => quote(boxes)}>Add to quotation</Button></div>)}</TileCalculator></section>}
    <Reviews p={p} />
    {p.related.length > 0 && <section className="wrap mt-16 md:mt-24"><AnimatedText className="title mb-7" text={s?.site.product.relatedTitle} /><Stagger className={GRID}>{p.related.map((x) => <ProductCard key={x.id} p={x} />)}</Stagger></section>}
    {!look && <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-4 border-t border-line bg-paper px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] md:hidden">{total !== null && (!p.tracksSlabs || slab) && <div className="tnum shrink-0"><p className="font-display text-lg leading-tight font-semibold">{formatINR(total, 0)}</p><p className="text-xs text-muted">{slab ? slab.slabNumber : formatStock(qty, v.stockUnit)}</p></div>}{main}</div>}</div>
}
