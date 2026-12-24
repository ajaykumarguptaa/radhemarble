import { useQuery } from '@tanstack/react-query'
import { Check as Tick, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { CardBones, ListingHeadBones, Waiting } from '@/components/Bones'
import { Img } from '@/components/Img'
import { GRID, ProductCard } from '@/components/ProductCard'
import { AnimatedText, Stagger } from '@/components/motion'
import { Seo } from '@/components/Seo'
import { Button, Check, Empty, ErrorBox, Input, LinkButton, Modal, Pager, Select } from '@/components/ui'
import { api, qs } from '@/lib/api'
import { useCategories, useCollections, useSettings, useTrack } from '@/lib/hooks'
import type { Card, Page } from '@/lib/types'

type Facet = { facet: 'brand' | 'finish' | 'colour' | 'material'; value: string; label: string; count: number }
const GROUPS = [['material', 'Material'], ['colour', 'Colour'], ['finish', 'Finish'], ['brand', 'Brand']] as const
const KEYS = ['material', 'colour', 'finish', 'brand', 'minPrice', 'maxPrice', 'inStock', 'isNew']

const FEW = 6, TYPING = 'typing'
const named = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).replace(/-/g, ' ')
/** Saved shortly after the last digit, at once on Enter or on leaving the box, and only when the number changed. `reset` drops what was typed. */
function PriceBox({ label, placeholder, value, reset, onTyping, onSave }: { label: string; placeholder: string; value: string; reset?: number; onTyping: () => void; onSave: (v: string) => void }) {
  const [text, setText] = useState(value), timer = useRef(0), stop = () => { clearTimeout(timer.current); timer.current = 0 }
  // An answer to an earlier digit must not overwrite what is being typed now.
  useEffect(() => { if (!timer.current) setText(value) }, [value])
  useEffect(() => { stop(); setText(value); return stop }, [reset])
  const save = (v: string) => { if (!timer.current) return; stop(); onSave(v) }
  return <Input aria-label={label} inputMode="numeric" enterKeyHint="done" placeholder={placeholder} value={text} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setText(v); stop(); timer.current = window.setTimeout(() => save(v), 500); onTyping() }} onBlur={() => save(text)} onKeyDown={(e) => e.key === 'Enter' && save(text)} />
}
const Pill = ({ label, count, checked, onChange }: { label: string; count?: number; checked: boolean; onChange: () => void }) => <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-line-strong bg-card px-3.5 text-[.9375rem] transition-transform duration-150 active:scale-[.97] has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-clay-deep"><input type="checkbox" className="sr-only" checked={checked} onChange={onChange} />{checked && <Tick aria-hidden className="pop size-4" />}{label}{count !== undefined && <span className={`tnum ${checked ? 'text-white' : 'text-muted'}`}>{count}</span>}</label>
/** Rows of checkboxes beside the grid, or pills inside the phone sheet. */
function Filters({ list: within, variant = 'side', reset, onWant }: { list: List; variant?: 'side' | 'sheet'; reset?: number; /** Told the address being asked for, or TYPING, before it is reached. */ onWant?: (to: string) => void }) {
  const [url, setSp] = useSearchParams(), scope = { ...within, featured: url.get('featured') ?? undefined, isNew: url.get('isNew') ?? undefined }
  // Counts are for the page being looked at. The old ones stay while "New arrivals" fetches others, so the options do not blink.
  const { data } = useQuery({ queryKey: ['facets', scope], queryFn: () => api<Facet[]>(`/facets${qs(scope)}`), placeholderData: (prev, q) => (sameList(q?.queryKey[1], within) ? prev : undefined) })
  const [all, setAll] = useState<string[]>([]), sheet = variant === 'sheet'
  // The address changes a few frames after a tap. The box ticks at once, and a second quick tap builds on the first.
  const [sp, setNow] = useState(url), latest = useRef(url)
  useLayoutEffect(() => { latest.current = url; setNow(url) }, [url])
  const put = (k: string, v: string) => { const p = new URLSearchParams(latest.current); v ? p.set(k, v) : p.delete(k); p.delete('page'); latest.current = p; setNow(p); onWant?.(p.toString()); setSp(p, { replace: true, preventScrollReset: true }) }
  const typing = () => onWant?.(TYPING)
  const picked = (k: string, from = sp) => from.get(k)?.split(',').filter(Boolean) ?? []
  const toggle = (k: string, v: string) => { const cur = picked(k, latest.current); put(k, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(',')) }
  const option = (key: string, label: string, checked: boolean, flip: () => void, count?: number) => sheet ? <Pill key={key} label={label} count={count} checked={checked} onChange={flip} /> : <Check key={key} checked={checked} onChange={flip} label={count === undefined ? label : <span className="flex gap-1.5">{label}<span className="tnum text-muted">{count}</span></span>} />
  const flag = (k: string, label: string) => option(k, label, sp.has(k), () => put(k, sp.has(k) ? '' : '1')), box = sheet ? 'flex flex-wrap gap-2' : ''
  return <div className="divide-y divide-line [&>fieldset]:py-4 [&>fieldset:first-child]:pt-0"><fieldset><legend className="sr-only">Availability</legend><div className={box}>{flag('inStock', 'In stock now')}{flag('isNew', 'New arrivals')}</div></fieldset>
    {GROUPS.map(([k, label]) => {
      const on = picked(k), found = data?.filter((f) => f.facet === k) ?? [], open = all.includes(k)
      // A ticked option stays, even when nothing here has it any more, so it can be unticked.
      const list: { value: string; label: string; count?: number }[] = [...found, ...(data ? on.filter((v) => !found.some((f) => f.value === v)).map((v) => ({ value: v, label: named(v) })) : [])]
      // A ticked option is never folded away.
      // One brand is still worth naming; one colour or finish is no choice.
      return (list.length > (k === 'brand' ? 0 : 1) || on.length > 0) && list.length > 0 && <fieldset key={k}><legend className={`float-left w-full font-display font-semibold ${sheet ? 'mb-2.5' : 'mb-1'}`}>{label}</legend><div className={`clear-both ${box}`}>{list.filter((f, i) => open || i < FEW || on.includes(f.value)).map((f) => option(f.value, f.label, on.includes(f.value), () => toggle(k, f.value), f.count))}</div>
        {list.length > FEW && <button type="button" aria-expanded={open} onClick={() => setAll((l) => (open ? l.filter((x) => x !== k) : [...l, k]))} className="link min-h-11 text-sm">{open ? 'Show fewer' : `Show all ${list.length}`}<span className="sr-only"> {label.toLowerCase()} options</span></button>}</fieldset>
    })}
    <fieldset><legend className="float-left mb-2 w-full font-display font-semibold">Price (₹)</legend><div className="clear-both flex items-center gap-2"><PriceBox label="Minimum price" placeholder="From" value={sp.get('minPrice') ?? ''} reset={reset} onTyping={typing} onSave={(v) => put('minPrice', v)} /><span className="text-muted">to</span><PriceBox label="Maximum price" placeholder="Any" value={sp.get('maxPrice') ?? ''} reset={reset} onTyping={typing} onSave={(v) => put('maxPrice', v)} /></div><p className="mt-2 text-sm text-muted">Compared in each product's own unit, such as per sq ft.</p></fieldset></div>
}
type List = { category?: string; collection?: string; q?: string }
/** Old results may stay on screen while new ones load, but only under the title they belong to. */
const sameList = (a: unknown, b: List) => { const x = a as List | undefined; return !!x && x.category === b.category && x.collection === b.collection && x.q === b.q }
const COLUMNS = `${GRID} lg:!grid-cols-3 xl:!grid-cols-4`, SIZES = '(min-width: 1280px) 17vw, (min-width: 1024px) 21vw, (min-width: 768px) 30vw, 46vw'
/** The first set of cards arrives with the unveil. Later sets, from a filter, a sort or a page, swap at once. */
function Grid({ items, dim }: { items: Card[]; dim: boolean }) {
  return <div hidden={!items.length}><Stagger className={`${COLUMNS} transition-opacity duration-200 ${dim ? 'opacity-60' : ''}`}>{items.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} priority={i < 2} sizes={SIZES} />)}</Stagger></div>
}
export default function Listing({ mode }: { mode: 'all' | 'category' | 'collection' | 'search' }) {
  const { slug } = useParams(), [sp, setSp] = useSearchParams(), [open, setOpen] = useState(false), { data: cats, isSuccess: catsOk, isError: catsBad } = useCategories(), { data: cols, isSuccess: colsOk, isError: colsBad } = useCollections()
  const cat = mode === 'category' ? cats?.find((c) => c.slug === slug) : undefined, col = mode === 'collection' ? cols?.find((c) => c.slug === slug) : undefined, kids = cat ? cats!.filter((c) => c.parentId === cat.id && c.productCount > 0) : [], parent = cat && cats?.find((c) => c.id === cat.parentId)
  const params = { ...Object.fromEntries(sp), category: mode === 'category' ? slug : undefined, collection: mode === 'collection' ? slug : undefined, pageSize: 24 }
  const { data, error, isPlaceholderData, refetch } = useQuery({ queryKey: ['products', params], queryFn: ({ signal }) => api<Page<Card>>(`/products${qs(params)}`, { signal }), placeholderData: (prev, q) => (sameList(q?.queryKey[1], params) ? prev : undefined) })
  const settings = useSettings(), page = settings?.site.pageText.products, q = sp.get('q') ?? '', title = mode === 'search' ? (q ? `Results for "${q}"` : 'Search') : mode === 'all' ? (page?.title || 'Products') : ((cat ?? col)?.name ?? (slug ?? '').replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase())), about = mode === 'all' ? page?.intro : (cat ?? col)?.description
  // The name is not known yet. If it cannot be fetched, the one in the address will do.
  const naming = mode === 'category' ? !catsOk && !catsBad : mode === 'collection' ? !colsOk && !colsBad : mode === 'all' && !settings
  useTrack('search', mode === 'search' && data ? q.trim() : undefined)
  // Between a tap and its answer the old number is wrong, so the sheet's button says it is updating.
  const [want, setWant] = useState<string | null>(null), [reset, setReset] = useState(0), busy = isPlaceholderData || (want !== null && want !== sp.toString())
  // Removing a chip removes the button in use: focus goes to the next chip, else to Filter, else to the count.
  const chips = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), next = useRef<number | null>(null)
  useLayoutEffect(() => {
    setWant((w) => (w === TYPING ? w : null))
    const i = next.current; next.current = null
    if (i === null) return
    const left = [...(chips.current?.querySelectorAll<HTMLElement>('[data-chip]') ?? [])], to = left[Math.min(i, left.length - 1)] ?? [...(bar.current?.querySelectorAll<HTMLElement>('[data-focus]') ?? [])].reverse().find((x) => x.offsetParent)
    to?.focus({ preventScroll: true })
  }, [sp])
  const active = KEYS.flatMap((k) => (['material', 'colour', 'finish', 'brand'].includes(k) ? (sp.get(k)?.split(',').filter(Boolean) ?? []).map((v) => [k, v] as const) : sp.get(k) ? [[k, ''] as const] : []))
  const drop = (k: string, v: string, i: number) => { next.current = i; setSp((p) => { const rest = (p.get(k) ?? '').split(',').filter((x) => x && x !== v); v && rest.length ? p.set(k, rest.join(',')) : p.delete(k); p.delete('page'); return p }, { preventScrollReset: true }) }
  const chip = (k: string, v: string) => v ? named(v) : { minPrice: `From ₹${sp.get(k)}`, maxPrice: `Up to ₹${sp.get(k)}`, inStock: 'In stock', isNew: 'New' }[k]
  const clear = () => { setReset((n) => n + 1); setWant(null); setSp((p) => { KEYS.forEach((k) => p.delete(k)); p.delete('page'); return p }, { preventScrollReset: true }) }, clearHere = () => { next.current = 0; clear() }
  // Leaving the box saves a price that is still being typed. Safari does not leave it when a button is tapped.
  const close = () => { (document.activeElement as HTMLElement | null)?.blur(); setOpen(false) }
  const idle = !active.length && want === null, list: List = { category: params.category, collection: params.collection, q: sp.get('q') ?? undefined }
  const count = (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`, none = !busy && data?.total === 0
  if ((mode === 'category' && catsOk && !cat) || (mode === 'collection' && colsOk && !col)) return <div className="wrap py-16"><Seo title="Not found" noindex /><Empty title="We could not find that range" body="It may have been renamed or retired." action={<LinkButton to="/categories">Browse categories</LinkButton>} /></div>
  return <><Seo title={naming ? 'Products' : title} description={about} image={(cat ?? col)?.image?.url} noindex={mode === 'search'} />
    <div className={`wrap ${mode === 'category' ? 'pt-3 md:pt-6' : 'pt-6 md:pt-8'}`}>{naming ? <ListingHeadBones crumb={mode === 'category'} /> : <>{mode === 'category' && <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-2 text-sm text-muted"><Link to="/categories" className="flex min-h-11 items-center hover:text-ink">Categories</Link>{parent && <><span aria-hidden>/</span><Link to={`/category/${parent.slug}`} className="flex min-h-11 items-center hover:text-ink">{parent.name}</Link></>}</nav>}
      <div className={col?.image ? 'grid items-end gap-6 md:grid-cols-2' : ''}>{col?.image && <Img image={col.image} alt="" ratio={16 / 10} sizes="(min-width: 768px) 48vw, 100vw" eager className="w-full rounded-lg md:order-2" />}<div><AnimatedText as="h1" effect="chars" className="title min-h-[1.1em]" text={title} />{about && <AnimatedText as="p" effect="blur" delay={.25} className="mt-3 max-w-2xl text-muted md:text-lg" text={about} />}</div></div></>}
      {kids.length > 0 && <ul className="scroller -mx-4 mt-6 gap-2 px-4 md:mx-0 md:flex-wrap md:px-0">{kids.map((k) => <li key={k.id} className="shrink-0 snap-start"><Link to={`/category/${k.slug}`} className="flex min-h-12 items-center gap-2.5 rounded-md border border-line-strong bg-card py-1 pr-4 pl-1 font-medium hover:border-ink">{k.image ? <Img image={k.image} alt="" ratio={1} sizes="40px" className="w-10 rounded-sm" /> : <span className="w-2" />}{k.name}</Link></li>)}</ul>}</div>
    <div className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 mt-5 border-y border-line bg-paper md:top-18 md:mt-6"><div ref={bar} className="wrap flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1"><p data-focus tabIndex={-1} aria-live="polite" className="tnum whitespace-nowrap max-[359px]:text-sm text-[.9375rem] text-muted">{data ? <span key={data.total} className="rise inline-block">{count(data.total)}</span> : error ? '' : 'Loading'}</p><div className="flex min-w-0 flex-[1_1_11.5rem] items-center justify-end gap-2"><Button data-focus variant="quiet" size="sm" className="shrink-0 lg:hidden pointer-coarse:!min-h-11" onClick={() => setOpen(true)}><SlidersHorizontal className={`size-4 shrink-0 ${active.length ? 'max-[359px]:hidden' : ''}`} /><span className="whitespace-nowrap">Filter{active.length > 0 && <> <span key={active.length} className="pop inline-block">({active.length})</span></>}</span></Button><Select aria-label="Sort by" value={sp.get('sort') ?? 'newest'} onChange={(e) => setSp((p) => { p.set('sort', e.target.value); p.delete('page'); return p }, { preventScrollReset: true })} className="!min-h-11 !w-auto min-w-0 text-ellipsis !py-1.5 !pr-8 !pl-3 !text-base sm:!text-[.9375rem] pointer-fine:md:!min-h-9"><option value="newest">Newest</option><option value="popular">Popular</option><option value="price_asc">Price: low first</option><option value="price_desc">Price: high first</option><option value="name">Name</option></Select></div></div></div>
    <div className="wrap mt-5 lg:mt-6 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12"><aside aria-label="Filters" className="hidden lg:block"><Filters key={slug} list={list} reset={reset} /></aside><div className="min-w-0">
      {active.length > 0 && <div ref={chips} className="mb-6 flex flex-wrap items-center gap-2">{active.map(([k, v], i) => <button data-chip key={k + v} type="button" onClick={() => drop(k, v, i)} className="pop flex min-h-11 items-center gap-1.5 rounded-md bg-sand px-3 text-sm font-medium pointer-fine:md:min-h-9">{chip(k, v)}<X aria-label="Remove filter" className="size-3.5" /></button>)}<button type="button" onClick={clearHere} className="link min-h-11 px-2 text-sm">Clear all</button></div>}
      {error ? <ErrorBox error={error} retry={() => void refetch()} /> : !data ? <Waiting className={COLUMNS}><CardBones /></Waiting> : <>{!data.items.length && <Empty title="No products match" body={active.length ? 'Remove a filter to see more.' : 'Try a different word, or browse by material.'} action={active.length ? <Button onClick={clearHere}>Clear filters</Button> : <LinkButton to="/categories">Browse categories</LinkButton>} />}{data.items.length > 0 && <h2 className="sr-only">Products</h2>}<Grid key={mode + (slug ?? '') + q} items={data.items} dim={isPlaceholderData} /></>}
      {data && <Pager page={data.page} pageCount={data.pageCount} onPage={(n) => setSp((p) => { p.set('page', String(n)); return p })} />}</div></div>
    {/* Clear all is there from the start, so the button beside it never moves under a second tap. It keeps focus, so it is not `disabled`. */}
    <Modal open={open} onClose={close} title="Filter" footer={<><Button variant="quiet" aria-disabled={idle} className={idle ? 'cursor-not-allowed opacity-45 hover:!border-line-strong' : ''} onClick={() => { if (!idle) clear() }}>Clear all</Button><Button className="sm:min-w-56" disabled={none} onClick={close}>{busy ? <span aria-busy>Updating</span> : none ? 'No products match' : data ? `Show ${count(data.total)}` : 'Show products'}</Button></>}><Filters variant="sheet" list={list} reset={reset} onWant={setWant} /></Modal></>
}
