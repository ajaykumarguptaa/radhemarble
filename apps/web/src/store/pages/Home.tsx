import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Phone } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { formatINR } from '@showroom/shared'
import { Img } from '@/components/Img'
import { Bone, CardBones, Waiting } from '@/components/Bones'
import { GRID, ProductCard } from '@/components/ProductCard'
import { AnimatedText, CardPhoto, Chalk, Drift, ScrollReveal, Stagger, still, useArrival } from '@/components/motion'
import { PhotoRing } from '@/components/PhotoRing'
import { Rail } from '@/components/Rail'
import { GoogleReviews } from '@/components/GoogleReviews'
import { TechName } from '@/components/Wordmarks'
import { Seo } from '@/components/Seo'
import { ErrorBox, LinkButton, Rating, SmartLink } from '@/components/ui'
import { api, qs } from '@/lib/api'
import { useHidesChat } from '@/lib/hides-chat'
import { useBrands, useCategories, useCollections, useSettings, useSettingsQuery } from '@/lib/hooks'
import type { Banner, Card, Home as HomeData, Page, Product, SectionView, Slab } from '@/lib/types'

/** The heading, a link on its right and the text below. `right` takes the link's place. */
function Head({ x: { title, body, ctaHref: to, ctaLabel: cta }, right, plain }: { x: SectionView; right?: ReactNode; plain?: boolean }) {
  const link = to && cta ? <SmartLink to={to} className="group inline-flex min-h-11 items-center gap-2 font-semibold"><span className="ln ln-rest">{cta}</span><ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-1" /></SmartLink> : null, side = right ?? link, long = !right && cta.length > 16
  return <div className={`relative mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 md:mb-8 md:gap-x-6 ${plain ? '' : 'pt-5 md:pt-7'}`}>{!plain && <Chalk />}
    <AnimatedText className={`title max-w-2xl ${long ? 'max-md:col-span-full' : ''}`} text={title} />
    {side && <div className={`md:col-start-2 md:row-start-1 ${body ? 'md:row-span-2' : ''} ${long ? 'max-md:order-last max-md:col-span-full' : ''}`}>{side}</div>}
    {body && <AnimatedText as="p" effect="blur" className="col-span-full mt-3 max-w-2xl text-muted md:col-span-1 md:text-lg" text={body} delay={.12} />}</div>
}
const GAP = 'mt-16 md:mt-24', BAND = `${GAP} py-12 md:py-16`
const Section = ({ children, gap = GAP }: { children: ReactNode; gap?: string }) => <section className={`wrap ${gap}`}>{children}</section>

/** An unlaid tile floor, shown where a photo is on its way. */
const Panes = ({ dark, laid, onDone }: { dark?: boolean; laid?: boolean; onDone?: () => void }) => <span aria-hidden data-laid={laid || undefined} onAnimationEnd={(e) => { if (e.target === e.currentTarget.lastElementChild) onDone?.() }} className={`panes ${dark ? 'panes-dark' : ''}`}>{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ '--d': (i % 4) + Math.floor(i / 4) } as CSSProperties} />)}</span>
/** The photo is in the page and loading all along; the panes above it leave corner to corner once it can be seen. */
function Laid({ ready, onPhoto, className, children }: { ready: boolean; onPhoto: () => void; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [step, setStep] = useState<'bare' | 'laid' | 'done'>(() => (still() ? 'done' : 'bare'))
  useEffect(() => {
    const el = ref.current, img = el?.querySelector('img'), lay = () => setStep((s) => (s === 'bare' ? 'laid' : s))
    if (!el || !ready) return
    if (!img || img.complete) { lay(); onPhoto(); return }
    // On a slow line, uncover a photo that is part way in. Until its first bytes arrive there is nothing to uncover.
    const t = setInterval(() => { if (!el.contains(img) || img.complete || img.naturalWidth) lay() }, 2500)
    const done = () => { lay(); onPhoto() }; el.addEventListener('load', done, true); el.addEventListener('error', done, true)
    return () => { clearInterval(t); el.removeEventListener('load', done, true); el.removeEventListener('error', done, true) }
  }, [ready])
  return <div ref={ref} className={className}>{children}{step !== 'done' && <Panes laid={step === 'laid'} onDone={() => setStep('done')} />}</div>
}
function Hero({ b, onPhoto }: { b?: Banner; onPhoto: () => void }) {
  const { data: cats } = useCategories(), h = useSettings()?.site.hero, buttons = useRef<HTMLDivElement>(null)
  const second = h?.secondLabel && h.secondHref ? h.secondLabel : '', pair = !!b?.ctaHref && !!second && Math.max(b.ctaLabel.length, second.length) <= 18
  useHidesChat(buttons, !!b)
  return <section className="home-hero lg:grid lg:grid-cols-[minmax(0,5.5fr)_minmax(0,6.5fr)]">
    <Laid ready={!!b} onPhoto={onPhoto} className="relative h-[29svh] min-h-48 overflow-hidden rounded-b-xl bg-sand md:h-[38svh] lg:order-2 lg:h-auto lg:min-h-0 lg:rounded-br-none">{b && <Drift intro><Img image={b.image} alt={b.image?.alt} sizes="(min-width: 1024px) 55vw, 100vw" eager className="absolute inset-0 size-full" /></Drift>}</Laid>
    <div className="wrap min-w-0 flex flex-col justify-between gap-6 pt-5 md:gap-8 md:pt-7 lg:mr-0 lg:max-w-none lg:py-9 lg:pr-10 lg:pl-[calc(max(0px,(100vw-88rem)/2)+2rem)] xl:pl-[calc(max(0px,(100vw-88rem)/2)+3rem)]">{b ? <div className="lg:my-auto">{b.eyebrow && <p className="mb-2 text-xs font-semibold tracking-[.12em] uppercase text-clay-deep md:mb-3">{b.eyebrow}</p>}<AnimatedText as="h1" effect="chars" className="display hero-heading" text={b.title} /><AnimatedText as="p" effect="blur" className="mt-3 max-w-md text-base leading-relaxed text-muted md:mt-4 md:text-lg" text={b.subtitle} delay={.15} />
      <div ref={buttons} className={`mt-5 grid gap-2.5 sm:flex sm:flex-wrap sm:gap-3 md:mt-6 ${pair ? 'xs:grid-cols-2' : ''}`}>{b.ctaHref && <LinkButton to={b.ctaHref} size="lg" className="max-sm:px-3">{b.ctaLabel}</LinkButton>}{h && second && <LinkButton to={h.secondHref} size="lg" variant="secondary" className="max-sm:px-3">{second}</LinkButton>}</div></div>
      : <Waiting className="lg:my-auto"><Bone className="mb-2 h-6 w-40 md:mb-4" /><div className="display hero-heading"><Bone i={1} className="mb-[.15em] h-[.85em] w-11/12" /><Bone i={1} className="h-[.85em] w-3/4" /></div><Bone i={2} className="mt-5 h-20 max-w-md md:mt-6" /><Bone i={3} className="mt-5 h-13 max-w-md md:mt-7" /></Waiting>}
      {cats ? <Stagger as="ul" className="grid grid-cols-3 gap-2">{(h?.tiles ?? []).flatMap((s) => cats.find((c) => c.slug === s) ?? []).map((c) => <li key={c.id}><Link to={`/category/${c.slug}`} className="group block"><CardPhoto className="rounded-sm!"><Img image={c.image} alt="" sizes="(min-width: 1024px) 13vw, 32vw" className="aspect-5/4 w-full lg:aspect-[5/3]" /></CardPhoto><span className="mt-1.5 flex items-center justify-between text-[.9375rem] font-medium"><span className="ln">{c.name}</span><ArrowUpRight aria-hidden className="nudge size-4 text-soft" /></span></Link></li>)}</Stagger>
        : <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <div key={i}><Bone i={i} className="aspect-5/4 lg:aspect-[5/3]" /><Bone i={i} className="mt-2.5 mb-1 h-4 w-2/3" /></div>)}</div>}</div></section>
}
/** Each new slab is drawn across the last one once its photo is in, so there is never a blank between two stones. */
function SlabPhoto({ slab }: { slab: Slab & { alt: string } }) {
  const [under, setUnder] = useState(slab), next = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = next.current, img = el?.querySelector('img'), swap = () => setUnder(slab); let on = false
    if (!el || slab.id === under.id) return
    if (!img || still()) { swap(); return }
    const draw = () => { on = true; el.setAttribute('data-in', '') }
    if (img.complete) { if (img.naturalWidth) draw(); else swap() }
    el.addEventListener('load', draw, true); el.addEventListener('error', swap, true)
    // Another slab was picked half way: what is showing becomes the one underneath.
    return () => { el.removeEventListener('load', draw, true); el.removeEventListener('error', swap, true); if (on) swap() }
  }, [slab.id, under.id])
  // The next photo loads eagerly: it is clipped to nothing at first, and a lazy one would wait for ever to be seen.
  return <span className="relative block aspect-[1.6] overflow-hidden rounded-lg bg-[#2e2d2a] outline outline-white/15">{(slab.id === under.id ? [slab] : [under, slab]).map((x) => { const top = x.id !== under.id; return <span key={x.id} ref={top ? next : undefined} onAnimationEnd={top ? () => setUnder(x) : undefined} aria-hidden={x.id !== slab.id || undefined} className={`absolute inset-0 ${top ? 'slab-next' : ''}`}><Img image={x.image} alt={x.alt} ratio={1.6} eager={top} sizes="(min-width: 1024px) 60vw, 100vw" className="size-full" /></span> })}</span>
}
/** Real slabs, live from stock: the thing a photo catalogue cannot do. */
function SlabPicker({ marble, x: sec, go }: { marble: Card[]; x: SectionView; go: boolean }) {
  const stones = marble.filter((m) => m.tracksSlabs && m.available > 0).sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || b.available - a.available).slice(0, 4)
  const [slug, setSlug] = useState<string>(), [slabId, setSlab] = useState<string>(), current = slug ?? stones[0]?.slug
  // The last stone stays up until the next one has loaded.
  const { data, error, refetch, isPlaceholderData } = useQuery({ queryKey: ['product', current], queryFn: () => api<Product>(`/products/${current}`), enabled: !!current && go, placeholderData: keepPreviousData })
  if (!stones.length) return null
  const slabs = data?.slabs.filter((x) => x.status === 'available') ?? [], slab = slabs.find((x) => x.id === slabId) ?? slabs[0]
  return <section className={`${BAND} on-dark rounded-xl bg-ink text-white lg:py-20`}><div className="wrap"><div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14">
    <div className="flex min-w-0 flex-col"><AnimatedText className="title" text={sec.title} /><AnimatedText as="p" effect="blur" className="mt-4 text-[#BDB8AF] md:text-lg" text={sec.body} delay={.12} />
      <div role="group" aria-label="Choose a stone" className="stones scroller -mx-4 mt-6 gap-2 px-4 lg:mx-0 lg:mt-8 lg:flex-col lg:gap-0 lg:px-0">{stones.map((m) => <button key={m.id} type="button" aria-pressed={current === m.slug} onClick={() => setSlug(m.slug)} className={`min-h-12 shrink-0 snap-start rounded-md border px-4 text-left font-medium lg:flex lg:min-h-14 lg:items-center lg:justify-between lg:rounded-none lg:border-x-0 lg:border-t-0 lg:border-[#55524c] lg:px-0 lg:text-lg ${current === m.slug ? 'border-white bg-white text-ink lg:bg-transparent lg:text-white' : 'border-[#55524c] text-[#BDB8AF] hover:text-white'}`}><span className="ln ln-centre">{m.name}</span><span className="tnum hidden text-sm font-normal lg:inline">{m.available} {m.available === 1 ? 'slab' : 'slabs'}</span></button>)}</div></div>
    <div className="min-w-0" aria-busy={isPlaceholderData || undefined}>{slab && data ? <><div className="grid grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto]"><Link to={`/product/${data.slug}?slab=${slab.id}`} className="block rounded-lg focus-visible:outline-white"><SlabPhoto slab={{ ...slab, alt: `${data.name}, slab ${slab.slabNumber}` }} /></Link>
      <div key={`y${slab.id}`} aria-hidden className="dim dim-y tnum text-sm max-sm:hidden"><i /><span>{slab.widthMm} mm</span><i /></div><div key={`x${slab.id}`} aria-hidden className="dim dim-x tnum text-sm"><i /><span>{slab.lengthMm} mm</span><i /></div></div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-4"><dl className="tnum flex flex-wrap gap-x-7 gap-y-2 text-[.9375rem]">{[['Slab', slab.slabNumber], ['Size', `${slab.lengthMm} × ${slab.widthMm} mm`], ['Area', `${slab.areaSqft.toFixed(1)} sq ft`], ['Price', formatINR(slab.sellingPrice, 0)]].map(([k, v]) => <div key={k}><dt className="text-sm text-[#BDB8AF]">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl><LinkButton to={`/product/${data.slug}?slab=${slab.id}`} variant="light">{sec.ctaLabel || 'View this slab'}</LinkButton></div>
      <div role="group" aria-label="Available slabs" className="scroller mt-6 gap-2 p-1">{slabs.map((x) => <button key={x.id} type="button" aria-label={`Slab ${x.slabNumber}`} aria-pressed={x.id === slab.id} onClick={() => setSlab(x.id)} className={`thumb w-24 shrink-0 overflow-hidden rounded-md focus-visible:outline-white sm:w-28 ${x.id === slab.id ? 'outline-2 outline-offset-2 outline-white' : 'opacity-60 hover:opacity-100'}`}><Img image={x.image} alt="" ratio={1.5} sizes="112px" className="w-full" /></button>)}</div></>
      : error ? <div className="text-ink"><ErrorBox error={error} retry={() => void refetch()} /></div> : data ? <p className="text-[#BDB8AF]">No slab of this stone is free just now. Please choose another.</p> : <Waiting><div className="relative aspect-[1.6] overflow-hidden rounded-lg"><Panes dark /></div><div className="h-64 sm:h-52" /></Waiting>}</div></div></div></section>
}
const ROW = 'scroller -mx-4 gap-3 px-4 *:w-[62vw] *:max-w-64 *:shrink-0 *:snap-start md:mx-0 md:grid md:grid-cols-4 md:gap-6 md:overflow-visible md:px-0 md:*:w-auto md:*:max-w-none'

/** Editors choose where the products come from; stock and prices are always live. */
function Products({ x, band, go }: { x: SectionView; band?: boolean; go: boolean }) {
  const row = x.layout === 'row', [kind, slug] = x.source.split(':'), n = row ? 4 : 8, q = qs({ pageSize: n, ...(kind === 'popular' ? { sort: 'popular' } : kind === 'new' ? { isNew: 1 } : kind === 'featured' ? { featured: 1 } : kind === 'category' ? { category: slug } : { collection: slug }) })
  const { data, isError } = useQuery({ queryKey: ['products', 'section', q], queryFn: () => api<Page<Card>>(`/products${q}`), enabled: go })
  if (data ? !data.items.length : isError) return null
  const list = !data ? <Waiting><div className={row ? ROW : GRID}><CardBones n={n} /></div></Waiting>
    : row ? <Rail label={x.title} line="md:hidden"><Stagger className={ROW}>{data.items.slice(0, 4).map((p) => <div key={p.id}><ProductCard p={p} sizes="(min-width: 768px) 24vw, 62vw" /></div>)}</Stagger></Rail>
    : <Stagger className={GRID}>{data.items.map((p) => <ProductCard key={p.id} p={p} />)}</Stagger>
  return band ? <section className={`${BAND} rounded-xl bg-sand [&_.card-photo]:bg-line [&_.card-photo_img]:bg-line`}><div className="wrap"><Head x={x} plain />{list}</div></section> : <Section><Head x={x} />{list}</Section>
}
/** A sample board. Eight samples make three full rows on a wide screen; on a phone they sit two deep and swipe. */
function Materials({ x, go }: { x: SectionView; go: boolean }) {
  const { data: cats, isError } = useCategories(), list = (go ? cats : undefined)?.filter((c) => c.parentId && c.image && c.productCount > 0).slice(0, 8), board = !list || list.length === 8
  if (list ? !list.length : isError && !cats) return null
  const cls = `scroller -mx-4 grid grid-flow-col grid-rows-2 auto-cols-[38vw] gap-x-2 gap-y-4 px-4 md:mx-0 md:grid-flow-row md:grid-cols-4 md:grid-rows-none md:gap-2 md:overflow-visible md:px-0 ${board ? 'md:auto-rows-[15rem]' : 'md:gap-y-8'}`, cell = (i: number) => (board ? i === 0 ? 'md:col-span-2 md:row-span-2' : i === 5 ? 'md:col-span-2' : '' : '')
  return <Section><Head x={x} />{list ? <Rail label={x.title} line="md:hidden"><Stagger as="ul" className={cls}>{list.map((c, i) => <li key={c.id} className={`min-w-0 snap-start ${cell(i)}`}><Link to={`/category/${c.slug}`} className="group flex h-full flex-col"><CardPhoto className={`rounded-sm! ${board ? 'md:min-h-0 md:flex-1' : ''}`}><Img image={c.image} alt="" sizes={i === 0 || i === 5 ? '(min-width: 768px) 48vw, 38vw' : '(min-width: 768px) 24vw, 38vw'} className={`aspect-square w-full ${board ? 'md:absolute md:inset-0 md:aspect-auto md:h-full' : ''}`} /></CardPhoto><span className="mt-2 flex items-baseline justify-between gap-2 md:pb-2"><span className="min-w-0 font-display leading-snug md:text-lg"><span className="ln">{c.name}</span></span><span className="tnum text-sm text-muted">{c.productCount}<span className="sr-only"> {c.productCount === 1 ? 'product' : 'products'}</span></span></span></Link></li>)}</Stagger></Rail>
    : <Waiting><div className={cls}>{Array.from({ length: 8 }, (_, i) => <div key={i} className={`flex flex-col ${cell(i)}`}><Bone i={i % 4} className="aspect-square md:aspect-auto md:flex-1" /><Bone i={i % 4} className="mt-3 mb-1 h-4 w-2/3 md:mb-3" /></div>)}</div></Waiting>}</Section>
}
const Floor = () => { const ref = useRef<HTMLDivElement>(null); useArrival(ref); return <div ref={ref} aria-hidden className="floor max-lg:hidden">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--d': (i % 6) + Math.floor(i / 6) } as CSSProperties} />)}</div> }
/** The shop's four-tile mark, with one tile set in place. */
function Mark({ i }: { i: number }) {
  const ref = useRef<SVGSVGElement>(null); useArrival(ref)
  return <svg ref={ref} viewBox="0 0 18 18" aria-hidden className="absolute top-0.5 left-0 size-7 sm:static sm:mb-4">{['M0 0h8.4v8.4H0z', 'M9.6 0H18v8.4H9.6z', 'M9.6 9.6H18V18H9.6z', 'M0 9.6h8.4V18H0z'].map((d, n) => <path key={d} d={d} className={n === i % 4 ? 'set-tile fill-clay' : 'fill-line-strong'} />)}</svg>
}
function Block({ x, data, band, go }: { x: SectionView; data?: HomeData; band?: boolean; go: boolean }) {
  const { data: cols } = useCollections(), { data: brands } = useBrands(), b = useSettings()?.business
  const actions = () => (x.ctaLabel && x.ctaHref) || (x.cta2Label && x.cta2Href) ? <div className="mt-8 flex flex-col gap-3 sm:flex-row">{x.ctaLabel && x.ctaHref && <LinkButton to={x.ctaHref} size="lg">{x.ctaLabel}</LinkButton>}{x.cta2Label && x.cta2Href && <LinkButton to={x.cta2Href} size="lg" variant="secondary">{x.cta2Label}</LinkButton>}</div> : null
  switch (x.type) {
    case 'products': return <Products x={x} band={band} go={go} />
    case 'slabs': return data ? <SlabPicker marble={data.marble} x={x} go={go} /> : null
    case 'categories': return <Materials x={x} go={go} />
    case 'rooms': { const list = cols?.filter((c) => c.isFeatured).slice(0, 3) ?? []; return list.length ? <Section><Head x={x} /><Stagger className="grid grid-cols-2 gap-x-3 gap-y-8 md:gap-x-6 md:gap-y-10">{list.map((c, i) => <Link key={c.id} to={`/collection/${c.slug}`} className={`group flex min-w-0 flex-col ${i === 0 ? 'max-md:col-span-2 md:row-span-2' : list.length === 2 ? 'max-md:col-span-2' : ''}`}><CardPhoto className={i === 0 ? 'md:flex-1' : ''}><Img image={c.image} alt="" sizes={i === 0 ? '(min-width: 768px) 48vw, 100vw' : '48vw'} className={`w-full ${i === 0 ? 'aspect-[4/3] md:aspect-auto md:h-full' : 'aspect-square md:aspect-[16/9]'}`} /></CardPhoto><span className="mt-3 flex items-start justify-between gap-3 md:mt-4"><span className="min-w-0"><span className={`block font-display leading-tight md:text-2xl ${i === 0 ? 'text-2xl' : 'text-lg'}`}><span className="ln">{c.name}</span></span><span className={`mt-1.5 block text-muted ${i === 0 ? '' : 'max-sm:sr-only'}`}>{c.description}</span></span><ArrowUpRight aria-hidden className="nudge mt-1 size-5 shrink-0 text-soft" /></span></Link>)}</Stagger></Section> : null }
    case 'gallery': { const list = data?.banners.filter((g) => g.placement === 'gallery') ?? []; /* A ring needs a few photos to look like one. */ if (list.length > 2) return <Section><Head x={x} /><PhotoRing label={x.title} shots={list} /></Section>; return list.length ? <Section><Rail label={x.title} head={(arrows) => <Head x={x} right={arrows ?? undefined} />}><Stagger className="scroller gallery -mx-4 gap-3 px-4 md:-mx-8 md:gap-5 md:px-8 md:[scroll-padding-inline:2rem] xl:-mx-12 xl:px-12 xl:[scroll-padding-inline:3rem]">{list.map((g) => <figure key={g.id} className="group w-[82vw] max-w-2xl shrink-0 snap-start md:w-[38vw]"><div className="overflow-hidden rounded-lg bg-sand"><Img image={g.image} alt={g.image?.alt} ratio={5 / 4} sizes="(min-width: 768px) 38vw, 82vw" className="w-full" /></div><figcaption className="mt-3 text-muted">{g.title}</figcaption></figure>)}</Stagger></Rail></Section> : null }
    case 'story': return <section className={`${GAP} overflow-clip rounded-xl bg-sand lg:grid lg:min-h-[32rem] lg:grid-cols-2`}><div className="relative aspect-[4/3] overflow-hidden lg:aspect-auto"><Drift><Img image={x.image} alt={x.image?.alt ?? ''} sizes="(min-width: 1024px) 50vw, 100vw" className="absolute inset-0 size-full" /></Drift></div><div className="flex flex-col justify-center px-4 py-14 md:px-8 md:py-20 lg:px-16 xl:px-24"><AnimatedText className="title" text={x.title} /><ScrollReveal className="mt-5 max-w-lg whitespace-pre-line text-muted md:text-lg" text={x.body} />{actions()}</div></section>
    case 'reasons': return x.items.length ? <Section><div className="relative grid gap-8 pt-6 md:gap-10 md:pt-10 lg:grid-cols-[1fr_2fr]"><Chalk className="bg-ink" /><div><AnimatedText className="title" text={x.title} />{x.body && <AnimatedText as="p" effect="blur" className="mt-4 max-w-md text-muted" text={x.body} delay={.12} />}</div><Stagger as="dl" className="grid gap-x-14 gap-y-7 sm:grid-cols-2 sm:gap-y-10">{x.items.map((w, i) => <div key={i} className="relative max-sm:pl-11"><dt className="font-display text-2xl leading-tight"><Mark i={i} />{w.title}</dt><dd className="mt-2 text-muted">{w.body}</dd></div>)}</Stagger></div></Section> : null
    case 'wordmark': return <Section gap="mt-12 md:mt-16"><TechName text={x.title || b?.name || ''} />{x.body && <AnimatedText as="p" effect="blur" className="mx-auto max-w-2xl text-center text-muted md:text-lg" text={x.body} />}</Section>
    case 'google': return <GoogleReviews title={x.title} body={x.body} />
    case 'reviews': return data?.testimonials.length ? <Section><Head x={x} /><Stagger className="grid gap-4 md:grid-cols-3 md:gap-6">{data.testimonials.slice(0, 3).map((t) => <blockquote key={t.id} className="flex flex-col rounded-md border border-line bg-card p-6 md:p-8"><Rating value={t.rating} /><p className="mt-4 flex-1 text-lg">{t.body}</p><footer className="mt-6 text-sm text-muted">{t.author} on <Link className="link" to={`/product/${t.slug}`}>{t.product}</Link></footer></blockquote>)}</Stagger></Section> : null
    case 'brands': { const list = brands?.filter((y) => y.isFeatured).slice(0, 10) ?? []; return list.length ? <Section><Head x={x} /><ul className="flex flex-wrap overflow-hidden rounded-lg border border-line">{list.map((y) => <li key={y.id} className="-mr-px -mb-px min-w-0 grow basis-1/2 border-r border-b border-line sm:basis-1/3 lg:basis-1/5"><Link to={`/products?brand=${y.slug}`} className="brand-cell grid min-h-24 place-items-center p-4 text-center -outline-offset-2 md:min-h-32">{y.image ? <Img image={y.image} alt={y.name} sizes="140px" fit="contain" className="h-12 bg-transparent" /> : <span className="font-display text-xl md:text-2xl">{y.name}</span>}</Link></li>)}</ul></Section> : null }
    case 'visit': return <Section><div className={`overflow-clip rounded-xl bg-sand lg:grid ${x.image ? 'lg:grid-cols-2' : 'lg:grid-cols-[3fr_2fr]'}`}><div className="p-6 py-12 sm:p-12 lg:p-16"><AnimatedText className="title" text={x.title} /><ScrollReveal className="mt-5 max-w-xl whitespace-pre-line text-muted md:text-lg" text={x.body} />{b?.address && <p className="mt-5 whitespace-pre-line">{b.address}</p>}{b?.hours && <p className="whitespace-pre-line text-muted">{b.hours}</p>}
      {(b?.phone || b?.mapUrl) && <p className="mt-2 flex flex-wrap gap-x-7 font-medium">{b.phone && <a href={`tel:${b.phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-11 items-center gap-2"><Phone aria-hidden className="size-4" /><span className="ln ln-rest">{b.phone}{b.contactPerson && ` (${b.contactPerson})`}</span></a>}{b.mapUrl && <a href={b.mapUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5"><span className="ln ln-rest">Directions</span><ArrowUpRight aria-hidden className="size-4" /></a>}</p>}{actions()}</div>{x.image ? <div className="relative aspect-[4/3] overflow-hidden lg:aspect-auto"><Drift><Img image={x.image} alt={x.image.alt} sizes="(min-width: 1024px) 45vw, 100vw" className="absolute inset-0 size-full" /></Drift></div> : <Floor />}</div></Section>
  }
}
export default function Home() {
  const home = useQuery({ queryKey: ['home'], queryFn: ({ signal }) => api<HomeData>('/home', { signal }) }), settings = useSettingsQuery(), { data } = home, s = settings.data, hero = data?.banners.find((b) => b.placement === 'hero'), b = s?.business
  // Every second row of products sits on a sand band, so the rows do not read as one long list.
  const sections = s?.home.sections.filter((x) => x.show) ?? [], rows = sections.filter((x) => x.type === 'products' && x.layout === 'row')
  // On a slow line the first photo comes first: products and their photos are asked for once it is in, or as soon as someone scrolls. A page already seen has it all.
  const [go, setGo] = useState(!!data), start = () => setGo(true)
  useEffect(() => { if (go) return; if (data && !hero) { start(); return } const t = setTimeout(start, 6000); addEventListener('scroll', start, { passive: true, once: true }); return () => { clearTimeout(t); removeEventListener('scroll', start) } }, [go, !data, !hero])
  const waiting = (!data && home.isFetching) || (!s && settings.isFetching)
  const [slow, setSlow] = useState(false)
  useEffect(() => { if (!waiting) { setSlow(false); return } const t = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(t) }, [waiting])
  const retry = () => { if (!data) void home.refetch(); if (!s) void settings.refetch() }
  const error = (!data && home.error) || (!s && settings.error)
  if (error && !waiting) return <div className="wrap py-20"><ErrorBox error={error} retry={retry} /></div>
  return <><Seo title={b?.name ?? 'Radhe Marble'} description={b?.tagline} image={hero?.image?.url} />
    {waiting && (slow || home.failureCount > 0 || settings.failureCount > 0) && <div className="wrap py-4"><p role="status" className="rounded-md border border-line bg-card p-4 text-muted">Connecting to the showroom server. This can take a minute; we’ll retry automatically.</p></div>}
    {!data || hero ? <Hero b={hero} onPhoto={start} /> : <h1 className="sr-only">{b?.name}</h1>}{sections.map((x) => <Block key={x.id} x={x} data={data} band={rows.indexOf(x) % 2 === 1} go={go} />)}</>
}
