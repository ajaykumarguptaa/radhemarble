import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, CircleCheck, MessageCircle, Phone, Plus } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'react-router'
import { z } from 'zod'
import { phone } from '@/components/AddressFields'
import { Bone, Waiting } from '@/components/Bones'
import { Img } from '@/components/Img'
import { GRID, ProductCard } from '@/components/ProductCard'
import { AnimatedText, CardPhoto, Stagger } from '@/components/motion'
import { Seo } from '@/components/Seo'
import { TileCalculator } from '@/components/TileCalculator'
import { btn, Button, Empty, ErrorBox, Field, Input, LinkButton, Loading, Textarea } from '@/components/ui'
import { api } from '@/lib/api'
import { toast, useBrands, useCategories, useMe, useSettings, useViewOnly, useWishlist } from '@/lib/hooks'
import { useHidesChat } from '@/lib/hides-chat'
import type { Home, PublicSettings } from '@/lib/types'
import { telLink, waLink } from '../Layout'

/** Title and intro come from Admin > Edit website. `wait` holds the shape of the page until they arrive. */
const Copy = ({ of, wait, ...p }: { of: keyof PublicSettings['site']['pageText']; children: ReactNode; narrow?: boolean; wait?: ReactNode }) => { const q = useQuery({ queryKey: ['settings'], queryFn: () => api<PublicSettings>('/settings'), staleTime: 300_000 }), t = q.data?.site.pageText[of]; return t ? <Page {...p} title={t.title} intro={t.intro || undefined} /> : q.isError ? <div className="wrap pt-8 md:pt-14"><ErrorBox error={q.error} retry={() => void q.refetch()} /></div> : wait ? <Waiting className="wrap pt-8 md:pt-14"><Bone className="h-9 w-60 max-w-full md:h-14 md:w-96" /><Bone i={1} className="mt-3 h-6 w-80 max-w-full" /><div className="mt-8 md:mt-12">{wait}</div></Waiting> : <Loading /> }
const Page = ({ title, intro, children, narrow, noindex }: { title: string; intro?: string; children: ReactNode; narrow?: boolean; noindex?: boolean }) => <div className={`wrap pt-8 md:pt-14 ${narrow ? '!max-w-3xl' : ''}`}><Seo title={title} description={intro} noindex={noindex} /><AnimatedText as="h1" effect="chars" className="title" text={title} />{intro && <AnimatedText as="p" effect="blur" className="mt-3 max-w-2xl text-muted md:text-lg" text={intro} delay={.2} />}<div className="mt-8 md:mt-12">{children}</div></div>
const CATS = 'grid grid-cols-1 gap-x-6 gap-y-7 md:grid-cols-2 md:gap-y-12 lg:grid-cols-3', CAT = 'grid grid-cols-[min(6.5rem,28vw)_minmax(0,1fr)] content-start gap-x-[min(1rem,5vw)] md:block'
const CategoryBones = () => <div className={CATS}>{Array.from({ length: 8 }, (_, i) => <div key={i} className={CAT}><Bone i={i % 4} className="aspect-square !rounded-md md:aspect-[1.5] md:!rounded-lg" /><div className="self-center md:mt-4"><Bone i={i % 4} className="h-6 w-1/2" /><Bone i={i % 4} className="mt-2 h-4 w-11/12" /></div></div>)}</div>
export function Categories() {
  const { data, error, refetch } = useCategories()
  // The grid reaches the screen edges on phones, so the swiping rows inside it do not make it wider than itself.
  return <Copy of="categories" wait={<CategoryBones />}>{error ? <ErrorBox error={error} retry={() => void refetch()} /> : !data ? <Waiting><CategoryBones /></Waiting> : <Stagger className={`${CATS} -mx-4 px-4 md:mx-0 md:px-0`}>{data.filter((c) => !c.parentId).map((c) => { const kids = data.filter((k) => k.parentId === c.id); return <section key={c.id} className={`group relative ${CAT}`}>
    <CardPhoto className="self-start max-md:rounded-md"><Img soft image={c.image} alt="" ratio={1.5} sizes="(min-width: 1024px) 30vw, (min-width: 768px) 48vw, 156px" className="w-full max-md:!aspect-square" /></CardPhoto>
    <div className="min-w-0 self-center wrap-anywhere md:mt-4"><h2 className="text-xl md:text-2xl"><Link to={`/category/${c.slug}`} className="after:absolute after:inset-0"><span className="ln">{c.name}</span></Link></h2><p className="mt-1 line-clamp-2 text-[.9375rem] text-muted md:line-clamp-none md:text-base">{c.description}</p></div>
    {kids.length > 0 && <ul className="scroller col-span-2 -mx-4 mt-3 gap-2 px-4 max-md:z-10 md:mx-0 md:mt-2 md:flex-wrap md:gap-x-5 md:gap-y-0 md:overflow-visible md:px-0">{kids.map((k) => <li key={k.id} className="shrink-0"><Link to={`/category/${k.slug}`} className="sub relative z-10 flex min-h-11 items-center max-md:rounded-md max-md:border max-md:border-line-strong max-md:bg-card max-md:px-3.5"><span className="ln ln-rest">{k.name}</span></Link></li>)}</ul>}</section> })}</Stagger>}</Copy>
}
const BrandBones = () => <div className="border-t border-line">{Array.from({ length: 6 }, (_, i) => <div key={i} className="grid min-h-24 content-center gap-2 border-b border-line py-5"><Bone i={i % 4} className="h-7 w-44" /><Bone i={i % 4} className="h-4 w-64 max-w-full" /></div>)}</div>
export function Brands() {
  const { data, error, refetch } = useBrands()
  return <Copy of="brands" wait={<BrandBones />}>{error ? <ErrorBox error={error} retry={() => void refetch()} /> : !data ? <Waiting><BrandBones /></Waiting> : <ul className="border-t border-line">{data.map((b) => <li key={b.id} className="border-b border-line"><Link to={`/products?brand=${b.slug}`} className="brand grid min-h-24 items-center gap-1 py-5 hover:bg-card active:bg-card sm:grid-cols-[1fr_1.4fr_auto] sm:gap-6 sm:px-3"><span className="brand-name font-display text-2xl"><span className="ln">{b.name}</span></span><span className="text-muted">{b.description}</span><span className="tnum flex items-center gap-3 text-sm">{b.productCount} {b.productCount === 1 ? 'product' : 'products'}<ArrowRight aria-hidden className="brand-arrow hidden size-5 md:block" /></span></Link></li>)}</ul>}</Copy>
}
export function Wishlist() {
  const { user, loading } = useMe(), { data, isPending } = useWishlist()
  return <Page title="Wishlist" noindex>{loading || (user && isPending) ? <Loading /> : !user ? <Empty title="Sign in to keep a wishlist" action={<LinkButton to="/login" state={{ from: '/wishlist' }}>Sign in</LinkButton>} /> : data?.length ? <div className={GRID}>{data.map((p) => <ProductCard key={p.id} p={p} />)}</div> : <Empty title="Nothing saved yet" body="Tap the heart on any product to keep it here." action={<LinkButton to="/products">Browse materials</LinkButton>} />}</Page>
}
export function CalculatorPage() {
  // While the calculator offers its own WhatsApp button, that one leads.
  const chat = !!useSettings()?.business.whatsapp, second = useViewOnly() && chat
  return <Copy of="calculator"><TileCalculator>{(boxes) => <LinkButton to="/category/tiles" block variant={second && boxes ? 'secondary' : 'primary'}>Browse tiles</LinkButton>}</TileCalculator></Copy>
}
const Prose = ({ body }: { body: string }) => <div className="grid gap-4 text-[1.0625rem] leading-relaxed">{body.split(/\n{2,}/).map((x, i) => (x.startsWith('## ') ? <h2 key={i} className="mt-4 text-2xl">{x.slice(3)}</h2> : <p key={i} className="whitespace-pre-line">{x}</p>))}</div>
export function TextPage({ page }: { page: 'about' | 'privacy' | 'terms' }) {
  const { data, error } = useQuery({ queryKey: ['page', page], queryFn: () => api<{ body: string }>(`/pages/${page}`) })
  return <Copy narrow of={page}>{error ? <ErrorBox error={error} /> : !data ? <Loading /> : data.body ? <Prose body={data.body} /> : <Empty title="This page is being written" body="Please contact the showroom with any question in the meantime." action={<LinkButton to="/contact">Contact us</LinkButton>} />}</Copy>
}
export function Faq() {
  const s = useSettings()
  return <Copy narrow of="faq">{!s ? <Loading /> : s.pages.faq.length ? <div className="border-t border-line">{s.pages.faq.map((f) => <details key={f.q} className="group border-b border-line"><summary className="flex min-h-16 list-none items-center justify-between gap-4 py-3 font-display text-lg [&::-webkit-details-marker]:hidden">{f.q}<Plus className="size-5 shrink-0 transition-transform duration-300 group-open:rotate-45" /></summary><p className="answer pb-6 whitespace-pre-line text-muted">{f.a}</p></details>)}</div> : <Empty title="Ask us directly" body="Send your question and the showroom will reply." action={<LinkButton to="/contact">Contact us</LinkButton>} />}</Copy>
}
/** A value drops below its label when large text leaves it no room. */
function Details() {
  const b = useSettings()?.business; if (!b) return null
  const rows = [['Address', b.address], ['Hours', b.hours], ['Contact person', b.contactPerson], ['Phone', b.phone && <a className="inline-flex min-h-11 items-center" href={telLink(b.phone)}><span className="ln ln-rest">{b.phone}</span></a>], ['WhatsApp', b.whatsapp && <a className="inline-flex min-h-11 items-center" target="_blank" rel="noreferrer" href={waLink(b.whatsapp)}><span className="ln ln-rest">Start a chat</span></a>], ['Email', b.email && <a className="link inline-flex min-h-11 items-center break-all" href={`mailto:${b.email}`}>{b.email}</a>], ['Google Maps', b.mapUrl.startsWith('https://') && <a className="link inline-flex min-h-11 items-center gap-1.5" target="_blank" rel="noreferrer" href={b.mapUrl}>Directions and reviews<ArrowUpRight aria-hidden className="size-4" /></a>], ['GSTIN', b.gstin]].filter(([, v]) => v)
  return rows.length ? <dl className="border-t border-line">{rows.map(([k, v]) => <div key={k as string} className="flex flex-wrap items-baseline gap-x-4 border-b border-line py-3"><dt className="w-26 max-w-full text-muted">{k}</dt><dd className="min-w-0 flex-[1_1_9rem] wrap-anywhere whitespace-pre-line">{v}</dd></div>)}</dl> : null
}
const callLabel = (person?: string) => (person ? `Call ${person}` : 'Call the shop')
/** Calling and WhatsApp come before the form: they are quicker for both sides. The number itself is in the list below. */
function Quick() {
  const b = useSettings()?.business, ref = useRef<HTMLDivElement>(null); useHidesChat(ref, !!(b?.phone || b?.whatsapp))
  if (!b?.phone && !b?.whatsapp) return null
  return <div ref={ref} className="mb-6 flex flex-wrap gap-2 *:flex-[1_1_8.5rem]">{b.phone && <LinkButton to={telLink(b.phone)} size="lg" className="!px-3"><Phone aria-hidden className="size-5 shrink-0" />{callLabel(b.contactPerson)}</LinkButton>}{b.whatsapp && <a href={waLink(b.whatsapp)} target="_blank" rel="noreferrer" className={`${btn({ variant: 'secondary', size: 'lg' })} !px-3`}><MessageCircle aria-hidden className="size-5 shrink-0" />WhatsApp</a>}</div>
}
const contact = z.object({ name: z.string().trim().min(2, 'Enter your name'), phone, email: z.email('Enter a valid email address').or(z.literal('')), message: z.string().trim().min(5, 'Write a short message') })
function Enquiry({ about }: { about?: string }) {
  const f = useForm({ resolver: zodResolver(contact), defaultValues: { name: '', phone: '', email: '', message: about ? `I would like to know more about ${about}.` : '' } }), e = f.formState.errors, send = useMutation({ mutationFn: (v: z.infer<typeof contact>) => api('/contact', { method: 'POST', body: v }), onSuccess: () => f.reset(), onError: toast.bad })
  const submit = useRef<HTMLButtonElement>(null), done = useRef<HTMLDivElement>(null); useHidesChat(submit, !send.isSuccess)
  // The form is gone, so focus goes to the message that took its place.
  useEffect(() => { if (send.isSuccess) done.current?.focus() }, [send.isSuccess])
  if (send.isSuccess) return <div ref={done} role="status" tabIndex={-1} className="outline-none"><Empty icon={<CircleCheck aria-hidden className="pop size-9 text-ok-deep" />} title="Message sent" body="We will call or write back during showroom hours." action={<Button variant="secondary" onClick={() => send.reset()}>Send another</Button>} /></div>
  return <form noValidate className="grid grid-cols-1 content-start gap-4 sm:grid-cols-2" onSubmit={f.handleSubmit((v) => send.mutate(v))}><h2 className="text-2xl sm:col-span-2">Send a message</h2><Field label="Name" error={e.name?.message}><Input autoComplete="name" {...f.register('name')} /></Field><Field label="Phone" error={e.phone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" {...f.register('phone')} /></Field><Field label="Email" optional error={e.email?.message} className="sm:col-span-2"><Input type="email" autoComplete="email" {...f.register('email')} /></Field><Field label="Message" error={e.message?.message} className="sm:col-span-2"><Textarea rows={6} {...f.register('message')} /></Field><Button ref={submit} type="submit" size="lg" busy={send.isPending} className="sm:col-span-2 sm:justify-self-start">Send message</Button></form>
}
export function Contact() {
  // Someone who came to ask about a product gets the form first.
  const about = new URLSearchParams(useLocation().search).get('about')?.slice(0, 160), form = <Enquiry key="form" about={about} />, shop = <div key="shop"><Quick /><Details /></div>
  return <Copy of="contact"><div className={`grid grid-cols-1 gap-12 lg:gap-16 ${about ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]' : 'lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'}`}>{about ? [form, shop] : [shop, form]}</div></Copy>
}
export function Showroom() {
  const view = useViewOnly(), b = useSettings()?.business
  const { data, isPending } = useQuery({ queryKey: ['home'], queryFn: () => api<Home>('/home') }), shots = data?.banners.filter((x) => x.placement === 'gallery') ?? [], wall = isPending || shots.length > 0, cols = 'columns-2 gap-3 md:gap-4'
  return <Copy of="showroom"><div className={wall ? 'grid grid-cols-1 gap-12 lg:grid-cols-[2fr_1fr] lg:gap-16' : 'max-w-xl'}>{isPending ? <Waiting className={cols}>{[0, 1, 2, 3].map((i) => <Bone key={i} i={i} className={`mb-3 !rounded-lg md:mb-4 ${i % 2 ? 'aspect-square' : 'aspect-3/4'}`} />)}</Waiting> : wall && <div className={cols}>{shots.map((g, i) => <Img key={g.id} soft image={g.image} alt={g.image?.alt} ratio={i % 2 ? 1 : 3 / 4} sizes="(min-width: 1024px) 30vw, 48vw" className="mb-3 w-full rounded-lg md:mb-4" />)}</div>}
    <div><Details /><div className="mt-6 flex flex-wrap gap-3 *:grow"><LinkButton to="/contact" size="lg" className="!px-4">Arrange a visit</LinkButton>{b?.phone && <LinkButton to={telLink(b.phone)} size="lg" variant="secondary" className="!px-4"><Phone aria-hidden className="size-5 shrink-0" />{callLabel(b.contactPerson)}</LinkButton>}{!view && <LinkButton to="/quotation" size="lg" variant="secondary">Request a quotation</LinkButton>}</div></div></div></Copy>
}
export const NotFound = () => <Page title="Page not found" noindex><Empty title="That page has moved or never existed" action={<LinkButton to="/">Go to the homepage</LinkButton>} /></Page>
