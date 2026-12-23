import { waNumber } from '@showroom/shared'
import { useMutation } from '@tanstack/react-query'
import { ShieldCheck, ArrowRight, Calculator, ChevronDown, ClipboardList, Heart, House, LayoutGrid, Menu, MessageCircle, Phone, Search, ShoppingBag, User as UserIcon } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { imageUrl, Img } from '@/components/Img'
import { PressureName } from '@/components/Wordmarks'
import { LiveLogo, useSmoothScroll } from '@/components/motion'
import { btn, Button, Empty, IconButton, Input, LinkButton, Modal, SmartLink, Toasts } from '@/components/ui'
import { api, qs } from '@/lib/api'
import { toast, useCart, useCategories, useDebounced, useMe, useQuoteList, useSettings, useViewOnly } from '@/lib/hooks'
import type { Card, Page, User } from '@/lib/types'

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
function Header({ openMenu, openSearch }: { openMenu: () => void; openSearch: () => void }) {
  const s = useSettings(), { data: cats } = useCategories(), { user } = useMe(), { data: cart } = useCart(), quotes = useQuoteList((x) => x.items.length), view = useViewOnly()
  const [open, setOpen] = useState<string | null>(null), loc = useLocation(); useEffect(() => setOpen(null), [loc.pathname])
  const top = (s?.site.nav ?? []).flatMap((slug) => cats?.find((c) => c.slug === slug) ?? [])
  return <header className="sticky top-0 z-40 border-b border-line bg-paper pt-[env(safe-area-inset-top)]" onKeyDown={(e) => e.key === 'Escape' && setOpen(null)}>
    <div className="wrap flex h-16 items-center gap-1 md:h-18">
      <IconButton label="Open menu" onClick={openMenu} className="-ml-2.5 lg:hidden"><Menu className="size-6" /></IconButton>
      <Link to="/" className="mr-auto flex min-h-11 min-w-0 items-center lg:mr-10" aria-label={`${s?.business.name ?? 'Radhe Marble'} home`}><LiveLogo name={s?.business.name ?? 'Radhe Marble'}><Logo name={s?.business.name} image={s?.site.logo?.url} /></LiveLogo></Link>
      <nav aria-label="Main" className="mr-auto hidden items-center lg:flex">{top.map((c) => { const kids = cats!.filter((k) => k.parentId === c.id); return <div key={c.id} onMouseEnter={() => setOpen(kids.length ? c.id : null)} onMouseLeave={() => setOpen(null)} className="relative flex items-center">
        <NavLink to={`/category/${c.slug}`} className={({ isActive }) => `flex min-h-11 items-center px-2.5 text-[.9375rem] font-medium xl:px-3 ${isActive ? 'text-clay-deep' : 'hover:text-clay-deep'}`}>{c.name}</NavLink>
        {kids.length > 0 && <button type="button" aria-label={`${c.name} subcategories`} aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="-ml-2 grid h-11 w-6 place-items-center"><ChevronDown className="size-3.5" /></button>}
        {open === c.id && <ul className="absolute top-full left-0 w-60 rounded-md border border-line bg-card py-2 shadow-pop">{kids.map((k) => <li key={k.id}><Link to={`/category/${k.slug}`} className="flex min-h-11 items-center justify-between px-4 hover:bg-sand">{k.name}<span className="tnum text-sm text-muted">{k.productCount}</span></Link></li>)}</ul>}</div> })}</nav>
      <IconButton label="Search" onClick={openSearch}><Search className="size-[1.375rem]" strokeWidth={1.75} /></IconButton>
      {view ? user?.role && <Link to="/admin/dashboard" aria-label={adminLabel} title={adminLabel} className="-mr-2 flex size-11 items-center justify-center gap-2 rounded-md font-medium hover:bg-sand lg:mr-0 lg:w-auto lg:px-3"><UserIcon className="size-[1.375rem]" strokeWidth={1.75} /><span className="hidden text-[.9375rem] whitespace-nowrap lg:inline">{adminLabel}</span></Link> : <>
      <Link to="/quotation" aria-label={`Quotation list, ${quotes} items`} title="Quotation list" className="relative hidden size-11 place-items-center rounded-md hover:bg-sand md:grid"><ClipboardList className="size-[1.375rem]" strokeWidth={1.75} /><Count n={quotes} /></Link>
      <Link to="/wishlist" aria-label="Wishlist" title="Wishlist" className="hidden size-11 place-items-center rounded-md hover:bg-sand md:grid"><Heart className="size-[1.375rem]" strokeWidth={1.75} /></Link>
      <Link to={user ? '/account' : '/login'} aria-label={user ? 'My account' : 'Sign in'} title={user ? 'My account' : 'Sign in'} className="grid size-11 place-items-center rounded-md hover:bg-sand"><UserIcon className="size-[1.375rem]" strokeWidth={1.75} /></Link>
      <Link to="/cart" aria-label={`Cart, ${cart?.items.length ?? 0} items`} title="Cart" className="relative -mr-2 grid size-11 place-items-center rounded-md hover:bg-sand"><ShoppingBag className="size-[1.375rem]" strokeWidth={1.75} /><Count n={cart?.items.length ?? 0} /></Link></>}
    </div></header>
}
function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: cats } = useCategories(), s = useSettings(), { user } = useMe(), view = useViewOnly()
  return <Modal open={open} onClose={onClose} title="Menu" side="left"><nav aria-label="Mobile" className="-mt-3">
    {cats?.filter((c) => !c.parentId).map((c) => { const kids = cats.filter((k) => k.parentId === c.id); return kids.length ? <details key={c.id} className="group border-b border-line"><summary className="flex min-h-14 list-none items-center justify-between font-display text-lg font-semibold tracking-tight [&::-webkit-details-marker]:hidden">{c.name}<ChevronDown className="size-5 text-soft transition-transform group-open:rotate-180" /></summary><ul className="pb-3"><li><Link onClick={onClose} to={`/category/${c.slug}`} className="flex min-h-11 items-center pl-3 font-medium">All {c.name.toLowerCase()}</Link></li>{kids.map((k) => <li key={k.id}><Link onClick={onClose} to={`/category/${k.slug}`} className="flex min-h-11 items-center pl-3 text-muted">{k.name}</Link></li>)}</ul></details> : <Link key={c.id} onClick={onClose} to={`/category/${c.slug}`} className="flex min-h-14 items-center border-b border-line font-display text-lg font-semibold tracking-tight">{c.name}</Link> })}
    <ul className="mt-4 text-[.9375rem]">{[['/calculator', 'Tile calculator'], ...(view ? [] : [['/quotation', 'Request a quotation'], ['/wishlist', 'Wishlist']]), ['/brands', 'Brands'], ['/showroom', 'Visit the showroom'], ['/contact', 'Contact'], ...(view ? [] : [[user ? '/account' : '/login', user ? 'My account' : 'Sign in or register']]), ...(!view && user?.role ? [['/admin/dashboard', 'Admin panel']] : [])].map(([to, l]) => <li key={to}><Link onClick={onClose} to={to!} className="flex min-h-11 items-center">{l}</Link></li>)}</ul>
    {view && user?.role && <Link to="/admin/dashboard" onClick={onClose} className={`${btn({ variant: 'secondary', block: true })} mt-4`}><UserIcon className="size-5" />{adminLabel}</Link>}
    {s?.business.phone && <a href={telLink(s.business.phone)} className="mt-3 flex min-h-12 items-center gap-3 font-medium"><Phone className="size-5" />{s.business.phone}</a>}
  </nav></Modal>
}
function TabBar({ openSearch }: { openSearch: () => void }) {
  const { pathname } = useLocation(), n = useQuoteList((x) => x.items.length), view = useViewOnly()
  // Pages with their own sticky action bar hide the tab bar, so there is only ever one.
  if (!view && /^\/(product\/|cart|checkout|quotation$)/.test(pathname)) return null
  const cls = 'relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[.75rem] font-medium', a = ({ isActive }: { isActive: boolean }) => `${cls} ${isActive ? 'text-clay-deep' : 'text-muted'}`
  return <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden"><NavLink end to="/" className={a}><House className="size-5" />Home</NavLink><NavLink to="/categories" className={a}><LayoutGrid className="size-5" />Shop</NavLink><button type="button" onClick={openSearch} className={`${cls} text-muted`}><Search className="size-5" />Search</button><NavLink to="/calculator" className={a}><Calculator className="size-5" />Calculate</NavLink>{view ? <NavLink to="/contact" className={a}><Phone className="size-5" />Contact</NavLink> : <NavLink to="/quotation" className={a}><span className="relative"><ClipboardList className="size-5" />{n > 0 && <i className="absolute -top-1 -right-1.5 size-2.5 rounded-full bg-clay" />}</span>Quote</NavLink>}</nav>
}
function Footer() {
  const s = useSettings(), b = s?.business, [email, setEmail] = useState(''), { user } = useMe(), view = useViewOnly()
  const join = useMutation({ mutationFn: () => api('/newsletter', { method: 'POST', body: { email } }), onSuccess: () => { toast.ok('You are on the list'); setEmail('') }, onError: toast.bad })
  return <footer className="mt-20 rounded-t-xl bg-ink pb-[calc(4.5rem+env(safe-area-inset-bottom))] text-[#BDB8AF] md:mt-32 md:pb-0"><div className="wrap grid gap-12 py-14 md:py-20 lg:grid-cols-[1.2fr_2fr]">
    <div className="max-w-md"><div className="text-white"><Logo name={b?.name} image={s?.site.logo?.url} light /></div><p className="mt-4">{b?.tagline}</p>{b?.address && <p className="mt-4 whitespace-pre-line">{b.address}</p>}{b?.phone && <a href={telLink(b.phone)} className="mt-2 inline-flex min-h-11 items-center gap-2 text-white"><Phone aria-hidden className="size-4" />{b.phone}</a>}{b?.hours && <p className="mt-2 whitespace-pre-line">{b.hours}</p>}
      {!view && s?.home.newsletterEnabled && <form className="mt-8" onSubmit={(e) => { e.preventDefault(); join.mutate() }}><label htmlFor="news" className="mb-2 block text-white">{s.site.footer.newsletterTitle}</label><div className="flex gap-2"><input id="news" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="min-h-12 min-w-0 flex-1 rounded-md border border-[#55524c] bg-transparent px-3.5 text-base text-white placeholder:text-[#98938a]" /><Button type="submit" variant="light" busy={join.isPending} aria-label="Subscribe"><ArrowRight className="size-5" /></Button></div></form>}</div>
    <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3">{s?.site.footer.columns.map((c, n) => <div key={n}><h2 className="mb-3 text-xl text-white">{c.title}</h2><ul>{c.links.filter((l) => l.href && !(view && l.href.startsWith('/quotation'))).map((l, i) => <li key={i}><SmartLink to={l.href} className="flex min-h-11 items-center text-[#BDB8AF] hover:text-white md:min-h-9">{l.label}</SmartLink></li>)}</ul></div>)}</div>
  </div>{b?.name && <div className="wrap pb-8 text-white md:pb-12"><PressureName name={b.name} /></div>}<div className={`wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#3d3b37] py-6 text-sm ${b?.whatsapp ? '!pr-24' : ''}`}><span>© {new Date().getFullYear()} {b?.name}</span>{b?.gstin && <span>GSTIN {b.gstin}</span>}<Link to="/admin/dashboard" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#55524c] px-4 font-medium text-white transition-colors hover:border-white"><ShieldCheck aria-hidden className="size-4" />Super admin</Link></div></footer>
}
export default function StoreLayout() {
  const [menu, setMenu] = useState(false), [search, setSearch] = useState(false), s = useSettings(), { pathname } = useLocation(), main = useRef<HTMLElement>(null), first = useRef(true), view = useViewOnly(), closed = view && /^\/(cart|checkout|quotation|wishlist|account|register)(\/|$)/.test(pathname)
  useSmoothScroll(pathname)
  // Holds the announcement's place while settings load, so the page does not jump down when it arrives.
  const [strip] = useState(() => localStorage.getItem('strip') !== '0'); useEffect(() => { if (s) localStorage.setItem('strip', s.home.announcement ? '1' : '0') }, [s])
  useEffect(() => { if (first.current) { first.current = false; return } main.current?.focus({ preventScroll: true }) }, [pathname])
  return <><a href="#main" className="sr-only z-50 bg-ink px-4 py-3 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
    {(s ? s.home.announcement : strip) && <p className="bg-ink px-4 py-2 text-center text-[.8125rem] text-white">{s?.home.announcement ?? '\u00a0'}</p>}
    <Header openMenu={() => setMenu(true)} openSearch={() => setSearch(true)} />
    <main id="main" ref={main} tabIndex={-1} className="min-h-dvh outline-none">{closed ? s ? <div className="wrap py-16"><h1 className="title mb-6">Viewing only</h1><Empty title="You cannot order on this website" body="Browse what we have, then contact us to buy." action={<LinkButton to="/products">Browse materials</LinkButton>} /></div> : null : <Outlet />}</main><Footer /><TabBar openSearch={() => setSearch(true)} />
    {s?.business.whatsapp && (view || !/^\/(product|cart|checkout|quotation)/.test(pathname)) && <a href={waLink(s.business.whatsapp)} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 grid size-13 place-items-center rounded-full bg-ok-deep text-white shadow-pop md:bottom-6"><MessageCircle className="size-6" /></a>}
    <MobileMenu open={menu} onClose={() => setMenu(false)} /><Modal open={search} onClose={() => setSearch(false)} title="Search"><SearchBox autoFocus onDone={() => setSearch(false)} /></Modal><Toasts /><ScrollRestoration /></>
}
