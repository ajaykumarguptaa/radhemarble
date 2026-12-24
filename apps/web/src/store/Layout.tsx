import { waNumber } from '@showroom/shared'
import { useMutation } from '@tanstack/react-query'
import { ShieldCheck, ArrowRight, Calculator, ChevronDown, ClipboardList, Heart, House, LayoutGrid, Menu, MessageCircle, Phone, Search, ShoppingBag, User as UserIcon } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { imageUrl, Img } from '@/components/Img'
import { PressureName } from '@/components/Wordmarks'
import { LiveLogo, still, useSmoothScroll, warmEngine } from '@/components/motion'
import { btn, Button, Empty, IconButton, Input, LinkButton, Modal, SmartLink, Toasts } from '@/components/ui'
import { api, qs } from '@/lib/api'
import { toast, useCart, useCategories, useDebounced, useMe, useQuoteList, useSettings, useViewOnly } from '@/lib/hooks'
import { useChatHidden } from '@/lib/hides-chat'
import type { Card, Category, Page, User } from '@/lib/types'

export const Logo = ({ name = 'Radhe Marble', light, image }: { name?: string; light?: boolean; image?: string | null }) => image ? <img src={imageUrl(image, 320)} alt={name} className={`h-9 w-auto max-w-44 object-contain object-left md:h-10 ${light ? 'rounded-sm bg-paper p-1' : ''}`} /> : <span className="flex min-w-0 items-center gap-2.5"><svg viewBox="0 0 18 18" aria-hidden className="size-6 shrink-0 max-[359px]:hidden"><path d="M0 0h8.4v8.4H0z" fill="#A66B50" /><path d="M9.6 0H18v8.4H9.6zM0 9.6h8.4V18H0z" fill={light ? '#F7F5F0' : '#20201E'} /><path d="M9.6 9.6H18V18H9.6z" fill="#77736D" /></svg><span data-name className="truncate font-display text-[1.5rem] leading-[1.15] max-[429px]:text-[1.3125rem] max-[359px]:text-[1.0625rem] in-[.admin]:text-[1.125rem]">{name}</span></span>
const Count = ({ n }: { n: number }) => (n > 0 ? <span aria-hidden className="tnum absolute top-0.5 right-0 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-clay-deep px-1 text-[.6875rem] font-bold text-white">{n > 99 ? '99+' : n}</span> : null)

function SearchBox({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const [q, setQ] = useState(''), term = useDebounced(q.trim(), 220), nav = useNavigate()
  const { data } = useQuery({ queryKey: ['suggest', term], queryFn: ({ signal }) => api<Page<Card>>(`/products${qs({ q: term, pageSize: 6 })}`, { signal }), enabled: term.length > 1 })
  const go = (e: FormEvent) => { e.preventDefault(); if (q.trim()) { nav(`/search${qs({ q: q.trim() })}`); onDone?.() } }
  return <div><form role="search" onSubmit={go} className="flex gap-2"><label className="relative flex-1"><span className="sr-only">Search products</span><Search aria-hidden className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-soft" /><Input type="search" enterKeyHint="search" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Marble, green tile, basin…" className="pl-11" /></label><Button type="submit">Search</Button></form>
    {term.length > 1 && data && <div className="mt-4">{data.items.length ? <ul className="divide-y divide-line">{data.items.map((p) => <li key={p.id}><Link to={`/product/${p.slug}`} onClick={onDone} className="flex min-h-16 items-center gap-4 py-2 hover:bg-sand"><Img image={p.image} alt="" ratio={1} sizes="56px" className="w-14 rounded-sm" /><span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block text-sm text-muted">{p.category}</span></span></Link></li>)}</ul> : <p className="py-4 text-muted">Nothing matches "{term}". Try a material, colour or finish.</p>}</div>}</div>
}
export const telLink = (n: string) => `tel:${n.replace(/[^+\d]/g, '')}`
export const waLink = (n: string, text?: string) => `https://wa.me/${waNumber(n) ?? n.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`

/** The one way in for staff while the shop is view-only. After signing in they land in the admin. */
/** Only staff who are signed in see a way to the admin. Others sign in at /admin. */
const adminLabel = 'Admin panel'
/** Menus leave out what has nothing in it. /categories still lists everything. */
const filled = (cats: Category[], parentId: string | null) => cats.filter((c) => c.parentId === parentId && c.productCount !== 0)
/** Subcategories beside a photo of their parent. The padding on top reaches up to the menu item, so the pointer never crosses a gap. */
function Drop({ of: c, kids }: { of: Category; kids: Category[] }) {
  // A panel near the right end moves left until it fits.
  const fit = (el: HTMLDivElement | null) => { if (!el) return; const over = el.getBoundingClientRect().right - document.documentElement.clientWidth + 16; if (over > 0) el.style.left = `${-over}px` }
  return <div ref={fit} data-drop className="absolute top-full left-0 pt-3.5"><div className={`drop grid gap-3 rounded-b-md border border-line bg-card p-3 shadow-pop ${c.image ? 'w-104 grid-cols-[minmax(0,1fr)_10rem]' : 'w-64'}`}>
    <ul>{kids.map((k) => <li key={k.id}><Link to={`/category/${k.slug}`} className="ln-fill flex min-h-11 items-center justify-between gap-3 bg-card px-3">{k.name}<span className="tnum text-sm text-muted">{k.productCount}</span></Link></li>)}</ul>
    {c.image && <Img image={c.image} alt="" ratio={4 / 5} sizes="160px" className="w-full rounded-sm" />}</div></div>
}
function Header({ openMenu, openSearch }: { openMenu: () => void; openSearch: () => void }) {
  const s = useSettings(), { data: cats } = useCategories(), { user } = useMe(), { data: cart } = useCart(), quotes = useQuoteList((x) => x.items.length), view = useViewOnly()
  const [open, setOpen] = useState<string | null>(null), loc = useLocation(); useEffect(() => setOpen(null), [loc.pathname])
  const top = (s?.site.nav ?? []).flatMap((slug) => cats?.find((c) => c.slug === slug) ?? [])
  // Escape inside a panel hands focus back to the button that opened it.
  const escape = (e: KeyboardEvent<HTMLElement>) => { if (e.key !== 'Escape') return; if ((e.target as Element).closest('[data-drop]')) e.currentTarget.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus(); setOpen(null) }
  return <header className="sticky top-0 z-40 border-b border-line bg-paper pt-[env(safe-area-inset-top)]" onKeyDown={escape}>
    <div className="wrap flex h-16 min-w-0 items-center gap-1 md:h-18">
      <IconButton label="Open menu" onClick={openMenu} className="-ml-2.5 lg:hidden"><Menu className="size-6" /></IconButton>
      <Link to="/" className="mr-auto flex min-h-11 min-w-0 items-center lg:mr-3 xl:mr-8" aria-label={`${s?.business.name ?? 'Radhe Marble'} home`}><LiveLogo name={s?.business.name ?? 'Radhe Marble'}><Logo name={s?.business.name} image={s?.site.logo?.url} /></LiveLogo></Link>
      {/* Only a mouse opens on hover: a tap would open the panel and close it again in one go. */}
      <nav aria-label="Main" className="mr-auto hidden min-w-0 items-center lg:flex">{top.map((c) => { const kids = filled(cats!, c.id); return <div key={c.id} onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(kids.length ? c.id : null)} onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(null)} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(null)} className="relative flex items-center">
        <NavLink to={`/category/${c.slug}`} className={({ isActive }) => `flex min-h-11 items-center px-2.5 text-[.9375rem] font-medium whitespace-nowrap xl:px-3 ${isActive ? 'text-clay-deep' : ''}`}><span className="ln">{c.name}</span></NavLink>
        {kids.length > 0 && <button type="button" aria-label={`${c.name} subcategories`} aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="-ml-2 grid h-11 w-6 place-items-center"><ChevronDown className="turn size-3.5" /></button>}
        {open === c.id && <Drop of={c} kids={kids} />}</div> })}</nav>
      {s?.business.phone && <a href={telLink(s.business.phone)} className="hidden min-h-11 shrink-0 items-center gap-2 border-l border-line px-3 text-[.9375rem] font-medium whitespace-nowrap xl:flex"><Phone aria-hidden className="size-4" /><span className="ln">{s.business.phone}</span></a>}
      <IconButton label="Search" onClick={openSearch}><Search className="size-[1.375rem]" strokeWidth={1.75} /></IconButton>
      {view ? user?.role && <Link to="/admin/dashboard" aria-label={adminLabel} title={adminLabel} className="-mr-2 flex size-11 items-center justify-center gap-2 rounded-md font-medium hover:bg-sand lg:mr-0 lg:w-auto lg:px-3"><UserIcon className="size-[1.375rem]" strokeWidth={1.75} /><span className="hidden text-[.9375rem] whitespace-nowrap lg:inline">{adminLabel}</span></Link> : <>
      <Link to="/quotation" aria-label={`Quotation list, ${quotes} items`} title="Quotation list" className="relative hidden size-11 place-items-center rounded-md hover:bg-sand md:grid"><ClipboardList className="size-[1.375rem]" strokeWidth={1.75} /><Count n={quotes} /></Link>
      <Link to="/wishlist" aria-label="Wishlist" title="Wishlist" className="hidden size-11 place-items-center rounded-md hover:bg-sand md:grid"><Heart className="size-[1.375rem]" strokeWidth={1.75} /></Link>
      <Link to={user ? '/account' : '/login'} aria-label={user ? 'My account' : 'Sign in'} title={user ? 'My account' : 'Sign in'} className="grid size-11 place-items-center rounded-md hover:bg-sand"><UserIcon className="size-[1.375rem]" strokeWidth={1.75} /></Link>
      <Link to="/cart" aria-label={`Cart, ${cart?.items.length ?? 0} items`} title="Cart" className="relative -mr-2 grid size-11 place-items-center rounded-md hover:bg-sand"><ShoppingBag className="size-[1.375rem]" strokeWidth={1.75} /><Count n={cart?.items.length ?? 0} /></Link></>}
    </div></header>
}
function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: cats } = useCategories(), s = useSettings(), { user } = useMe(), view = useViewOnly(), b = s?.business, nth = (i: number) => ({ '--i': i }) as CSSProperties
  const row = 'flex min-h-16 items-center gap-4 font-display text-xl', face = (c: Category) => <><Img image={c.image} alt="" ratio={1} sizes="48px" className="size-12 shrink-0 rounded-sm" /><span className="min-w-0 flex-1">{c.name}</span></>
  const top = filled(cats ?? [], null)
  // Calling is what most visitors want, so it stays at the bottom, under the thumb.
  const contact = (b?.phone || b?.whatsapp) && <div className="grid w-full gap-2">
    {b.phone && <a href={telLink(b.phone)} className={btn({ block: true })}><Phone aria-hidden className="size-5" />{b.phone}{b.contactPerson && ` (${b.contactPerson})`}</a>}
    {b.whatsapp && <a href={waLink(b.whatsapp)} target="_blank" rel="noreferrer" className={btn({ variant: 'secondary', block: true })}><MessageCircle aria-hidden className="size-5" />WhatsApp</a>}</div>
  return <Modal open={open} onClose={onClose} title="Menu" side="left" footer={contact || undefined}><nav aria-label="Mobile" className="-mt-3">
    {top.map((c, i) => { const kids = filled(cats!, c.id); return kids.length ? <details key={c.id} style={nth(i)} className="menu-group row-in border-b border-line"><summary className={`${row} list-none [&::-webkit-details-marker]:hidden`}>{face(c)}<ChevronDown aria-hidden className="turn size-5 shrink-0 text-soft" /></summary><ul className="pb-3 pl-16"><li><Link onClick={onClose} to={`/category/${c.slug}`} className="flex min-h-11 items-center font-medium">All {c.name.toLowerCase()}</Link></li>{kids.map((k) => <li key={k.id}><Link onClick={onClose} to={`/category/${k.slug}`} className="flex min-h-11 items-center text-muted">{k.name}</Link></li>)}</ul></details> : <Link key={c.id} style={nth(i)} onClick={onClose} to={`/category/${c.slug}`} className={`${row} row-in border-b border-line`}>{face(c)}</Link> })}
    <ul style={nth(top.length)} className="row-in mt-4 grid gap-x-4 text-[.9375rem] xs:grid-cols-2">{[['/calculator', 'Tile calculator'], ...(view ? [] : [['/quotation', 'Request a quotation'], ['/wishlist', 'Wishlist']]), ['/brands', 'Brands'], ['/showroom', 'Visit the showroom'], ['/contact', 'Contact'], ...(view ? [] : [[user ? '/account' : '/login', user ? 'My account' : 'Sign in or register']]), ...(!view && user?.role ? [['/admin/dashboard', 'Admin panel']] : [])].map(([to, l]) => <li key={to}><Link onClick={onClose} to={to!} className="flex min-h-11 items-center">{l}</Link></li>)}</ul>
    {view && user?.role && <Link to="/admin/dashboard" onClick={onClose} className={`${btn({ variant: 'secondary', block: true })} mt-4`}><UserIcon className="size-5" />{adminLabel}</Link>}
  </nav></Modal>
}
function TabBar({ openSearch }: { openSearch: () => void }) {
  const { pathname } = useLocation(), n = useQuoteList((x) => x.items.length), view = useViewOnly(), last = useRef(0)
  // Pages with their own sticky action bar hide the tab bar, so there is only ever one.
  if (!view && /^\/(product\/|cart|checkout|quotation$)/.test(pathname)) return null
  // One tile slides between the five places. On a page that is in none of them it fades where it is.
  const at = [/^\/$/, /^\/categories(\/|$)/, null, /^\/calculator(\/|$)/, view ? /^\/contact(\/|$)/ : /^\/quotation(\/|$)/].findIndex((x) => x?.test(pathname)); if (at >= 0) last.current = at
  const cls = 'tab relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[.75rem] font-medium', a = ({ isActive }: { isActive: boolean }) => `${cls} ${isActive ? 'text-clay-deep' : 'text-muted'}`
  return <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden"><i aria-hidden className="tab-tile" data-off={at < 0 || undefined} style={{ transform: `translateX(${last.current * 100}%)` }} /><NavLink end to="/" className={a}><House className="size-5" />Home</NavLink><NavLink to="/categories" className={a}><LayoutGrid className="size-5" />Shop</NavLink><button type="button" onClick={openSearch} className={`${cls} text-muted`}><Search className="size-5" />Search</button><NavLink to="/calculator" className={a}><Calculator className="size-5" />Calculate</NavLink>{view ? <NavLink to="/contact" className={a}><Phone className="size-5" />Contact</NavLink> : <NavLink to="/quotation" className={a}><span className="relative"><ClipboardList className="size-5" />{n > 0 && <i className="absolute -top-1 -right-1.5 size-2.5 rounded-full bg-clay" />}</span>Quote</NavLink>}</nav>
}
/** The clay line along the footer's top edge, drawn as it comes into view. It starts drawn, and is only wound back while still below the screen. */
function Edge() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || still() || el.getBoundingClientRect().top < innerHeight) return
    el.setAttribute('data-wait', '')
    const show = () => el.removeAttribute('data-wait'), io = new IntersectionObserver(([x]) => { if (x!.isIntersecting || x!.boundingClientRect.top < 0) { io.disconnect(); show() } }, { rootMargin: '0px 0px -8% 0px' }); io.observe(el.parentElement!)
    return () => { io.disconnect(); show() }
  }, [])
  return <i ref={ref} aria-hidden className="edge" />
}
function Footer() {
  const s = useSettings(), b = s?.business, [email, setEmail] = useState(''), { user } = useMe(), view = useViewOnly()
  const join = useMutation({ mutationFn: () => api('/newsletter', { method: 'POST', body: { email } }), onSuccess: () => { toast.ok('You are on the list'); setEmail('') }, onError: toast.bad })
  // On phones the extra room at the bottom is where the round WhatsApp button rests, clear of every link.
  return <footer className="on-dark relative mt-16 rounded-t-xl bg-ink pb-[calc(8.5rem+env(safe-area-inset-bottom))] text-[#BDB8AF] md:mt-24 md:pb-0"><Edge /><div className="wrap grid gap-8 py-12 md:gap-10 md:py-16 lg:grid-cols-[1.2fr_2fr]">
    <div className="max-w-md"><div className="text-white"><Logo name={b?.name} image={s?.site.logo?.url} light /></div>{b?.phone && <a href={telLink(b.phone)} className={`${btn({ variant: 'light', size: 'lg', block: true })} mt-6 md:hidden`}><Phone aria-hidden className="size-5" />{b.phone}{b.contactPerson && ` (${b.contactPerson})`}</a>}<p className="mt-4">{b?.tagline}</p>{b?.address && <p className="mt-4 whitespace-pre-line">{b.address}</p>}{b?.phone && <a href={telLink(b.phone)} className="mt-2 hidden min-h-11 items-center gap-2 text-white md:inline-flex"><Phone aria-hidden className="size-4" /><span className="ln">{b.phone}{b.contactPerson && ` (${b.contactPerson})`}</span></a>}{b?.hours && <p className="mt-2 whitespace-pre-line">{b.hours}</p>}
      {!view && s?.home.newsletterEnabled && <form className="mt-8" onSubmit={(e) => { e.preventDefault(); join.mutate() }}><label htmlFor="news" className="mb-2 block text-white">{s.site.footer.newsletterTitle}</label><div className="flex gap-2"><input id="news" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="min-h-12 min-w-0 flex-1 rounded-md border border-[#55524c] bg-transparent px-3.5 text-base text-white placeholder:text-[#98938a]" /><Button type="submit" variant="light" busy={join.isPending} aria-label="Subscribe"><ArrowRight className="size-5" /></Button></div></form>}</div>
    <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3">{s?.site.footer.columns.map((c, n) => <div key={n}><h2 className="mb-3 text-xl text-white">{c.title}</h2><ul>{c.links.filter((l) => l.href && !(view && l.href.startsWith('/quotation'))).map((l, i) => <li key={i}><SmartLink to={l.href} className="flex min-h-11 items-center text-[#BDB8AF] hover:text-white focus-visible:text-white md:pointer-fine:min-h-9"><span className="ln">{l.label}</span></SmartLink></li>)}</ul></div>)}</div>
  </div>{b?.name && <div className="wrap pb-8 text-white md:pb-12"><PressureName name={b.name} /></div>}<div className={`wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#3d3b37] py-6 text-sm ${b?.whatsapp ? 'md:!pr-24' : ''}`}><span>© {new Date().getFullYear()} {b?.name}</span>{b?.gstin && <span>GSTIN {b.gstin}</span>}<Link to="/admin/dashboard" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#55524c] px-4 font-medium text-white hover:border-white"><ShieldCheck aria-hidden className="size-4" />Super admin</Link></div></footer>
}
const small = '(width < 64rem)', phones = (f: () => void) => { const q = matchMedia(small); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }
/** Below lg the button steps aside while a page's own buttons are on screen. */
function ChatButton({ number }: { number: string }) {
  const away = [useChatHidden(), useSyncExternalStore(phones, () => matchMedia(small).matches)].every(Boolean)
  return <a href={waLink(number)} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" inert={away} className="chat fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 grid size-13 place-items-center rounded-full bg-ok-deep text-white shadow-pop md:bottom-6"><MessageCircle className="size-6" /></a>
}
export default function StoreLayout() {
  const [menu, setMenu] = useState(false), [search, setSearch] = useState(false), s = useSettings(), { pathname } = useLocation(), main = useRef<HTMLElement>(null), first = useRef(true), view = useViewOnly(), closed = view && /^\/(cart|checkout|quotation|wishlist|account|register)(\/|$)/.test(pathname)
  useEffect(warmEngine, []); useSmoothScroll(pathname)
  // Holds the announcement's place while settings load, so the page does not jump down when it arrives.
  const [strip] = useState(() => localStorage.getItem('strip') !== '0'); useEffect(() => { if (s) localStorage.setItem('strip', s.home.announcement ? '1' : '0') }, [s])
  useEffect(() => { if (first.current) { first.current = false; return } main.current?.focus({ preventScroll: true }) }, [pathname])
  return <><a href="#main" className="sr-only z-50 bg-ink px-4 py-3 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
    {(s ? s.home.announcement : strip) && <p className="bg-ink px-4 py-2 text-center text-[.8125rem] text-white">{s?.home.announcement ?? '\u00a0'}</p>}
    <Header openMenu={() => setMenu(true)} openSearch={() => setSearch(true)} />
    <main id="main" ref={main} tabIndex={-1} className="min-h-dvh outline-none">{closed ? s ? <div className="wrap py-16"><h1 className="title mb-6">Viewing only</h1><Empty title="You cannot order on this website" body="Browse what we have, then contact us to buy." action={<LinkButton to="/products">Browse materials</LinkButton>} /></div> : null : <Outlet />}</main><Footer /><TabBar openSearch={() => setSearch(true)} />
    {s?.business.whatsapp && (view || !/^\/(product|cart|checkout|quotation)/.test(pathname)) && <ChatButton number={s.business.whatsapp} />}
    <MobileMenu open={menu} onClose={() => setMenu(false)} /><Modal open={search} onClose={() => setSearch(false)} title="Search"><SearchBox autoFocus onDone={() => setSearch(false)} /></Modal><Toasts /><ScrollRestoration /></>
}
