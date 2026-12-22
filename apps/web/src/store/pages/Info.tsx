import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'react-router'
import { z } from 'zod'
import { phone } from '@/components/AddressFields'
import { Img } from '@/components/Img'
import { GRID, ProductCard } from '@/components/ProductCard'
import { AnimatedText, CardPhoto, Stagger } from '@/components/motion'
import { Seo } from '@/components/Seo'
import { TileCalculator } from '@/components/TileCalculator'
import { Button, Empty, ErrorBox, Field, Input, LinkButton, Loading, Textarea } from '@/components/ui'
import { api } from '@/lib/api'
import { toast, useBrands, useCategories, useMe, useSettings, useViewOnly, useWishlist } from '@/lib/hooks'
import type { Home, PublicSettings } from '@/lib/types'
import { telLink, waLink } from '../Layout'

/** Title and intro come from Admin > Edit website. */
const Copy = ({ of, ...p }: { of: keyof PublicSettings['site']['pageText']; children: React.ReactNode; narrow?: boolean }) => { const t = useSettings()?.site.pageText[of]; return t ? <Page {...p} title={t.title} intro={t.intro || undefined} /> : <Loading /> }
const Page = ({ title, intro, children, narrow, noindex }: { title: string; intro?: string; children: React.ReactNode; narrow?: boolean; noindex?: boolean }) => <div className={`wrap pt-8 md:pt-14 ${narrow ? '!max-w-3xl' : ''}`}><Seo title={title} description={intro} noindex={noindex} /><AnimatedText as="h1" effect="chars" className="title" text={title} />{intro && <AnimatedText as="p" effect="blur" className="mt-3 max-w-2xl text-muted md:text-lg" text={intro} delay={.2} />}<div className="mt-8 md:mt-12">{children}</div></div>
export function Categories() {
  const { data, error } = useCategories()
  return <Copy of="categories">{error ? <ErrorBox error={error} /> : !data ? <Loading /> : <Stagger className="grid gap-x-6 gap-y-12 md:grid-cols-2 lg:grid-cols-3">{data.filter((c) => !c.parentId).map((c) => <section key={c.id}><Link to={`/category/${c.slug}`} className="group block"><CardPhoto><Img image={c.image} alt="" ratio={1.5} sizes="(min-width: 1024px) 30vw, (min-width: 768px) 48vw, 100vw" className="w-full" /></CardPhoto><h2 className="mt-4 text-2xl">{c.name}</h2></Link><p className="mt-1 text-muted">{c.description}</p><ul className="mt-2 flex flex-wrap gap-x-5">{data.filter((k) => k.parentId === c.id).map((k) => <li key={k.id}><Link to={`/category/${k.slug}`} className="link flex min-h-11 items-center">{k.name}</Link></li>)}</ul></section>)}</Stagger>}</Copy>
}
export function Brands() {
  const { data } = useBrands()
  return <Copy of="brands">{!data ? <Loading /> : <ul className="border-t border-line">{data.map((b) => <li key={b.id} className="border-b border-line"><Link to={`/products?brand=${b.slug}`} className="grid min-h-24 items-center gap-1 py-5 transition-colors hover:bg-card sm:grid-cols-[1fr_1.4fr_auto] sm:gap-6 sm:px-3"><span className="font-display text-2xl font-semibold tracking-tight">{b.name}</span><span className="text-muted">{b.description}</span><span className="tnum text-sm">{b.productCount} products</span></Link></li>)}</ul>}</Copy>
}
export function Wishlist() {
  const { user, loading } = useMe(), { data, isPending } = useWishlist()
  return <Page title="Wishlist" noindex>{loading || (user && isPending) ? <Loading /> : !user ? <Empty title="Sign in to keep a wishlist" action={<LinkButton to="/login" state={{ from: '/wishlist' }}>Sign in</LinkButton>} /> : data?.length ? <div className={GRID}>{data.map((p) => <ProductCard key={p.id} p={p} />)}</div> : <Empty title="Nothing saved yet" body="Tap the heart on any product to keep it here." action={<LinkButton to="/products">Browse materials</LinkButton>} />}</Page>
}
export const CalculatorPage = () => <Copy of="calculator"><TileCalculator>{() => <LinkButton to="/category/tiles" block>Browse tiles</LinkButton>}</TileCalculator></Copy>
const Prose = ({ body }: { body: string }) => <div className="grid gap-4 text-[1.0625rem] leading-relaxed">{body.split(/\n{2,}/).map((x, i) => (x.startsWith('## ') ? <h2 key={i} className="mt-4 text-2xl">{x.slice(3)}</h2> : <p key={i} className="whitespace-pre-line">{x}</p>))}</div>
export function TextPage({ page }: { page: 'about' | 'privacy' | 'terms' }) {
  const { data, error } = useQuery({ queryKey: ['page', page], queryFn: () => api<{ body: string }>(`/pages/${page}`) })
  return <Copy narrow of={page}>{error ? <ErrorBox error={error} /> : !data ? <Loading /> : data.body ? <Prose body={data.body} /> : <Empty title="This page is being written" body="Please contact the showroom with any question in the meantime." action={<LinkButton to="/contact">Contact us</LinkButton>} />}</Copy>
}
export function Faq() {
  const s = useSettings()
  return <Copy narrow of="faq">{!s ? <Loading /> : s.pages.faq.length ? <div className="border-t border-line">{s.pages.faq.map((f) => <details key={f.q} className="group border-b border-line"><summary className="flex min-h-16 list-none items-center justify-between gap-4 py-3 font-display text-lg font-semibold tracking-tight [&::-webkit-details-marker]:hidden">{f.q}<Plus className="size-5 shrink-0 transition-transform group-open:rotate-45" /></summary><p className="pb-6 whitespace-pre-line text-muted">{f.a}</p></details>)}</div> : <Empty title="Ask us directly" body="Send your question and the showroom will reply." action={<LinkButton to="/contact">Contact us</LinkButton>} />}</Copy>
}
function Details() {
  const b = useSettings()?.business; if (!b) return null
  const rows = [['Address', b.address], ['Hours', b.hours], ['Phone', b.phone && <a className="link inline-flex min-h-11 items-center" href={telLink(b.phone)}>{b.phone}</a>], ['WhatsApp', b.whatsapp && <a className="link inline-flex min-h-11 items-center" target="_blank" rel="noreferrer" href={waLink(b.whatsapp)}>Start a chat</a>], ['Email', b.email && <a className="link inline-flex min-h-11 items-center break-all" href={`mailto:${b.email}`}>{b.email}</a>], ['Google Maps', b.mapUrl.startsWith('https://') && <a className="link inline-flex min-h-11 items-center" target="_blank" rel="noreferrer" href={b.mapUrl}>Directions and reviews</a>], ['GSTIN', b.gstin]].filter(([, v]) => v)
  return rows.length ? <dl className="border-t border-line">{rows.map(([k, v]) => <div key={k as string} className="grid grid-cols-[6.5rem_1fr] items-baseline gap-4 border-b border-line py-3"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}</dl> : null
}
const contact = z.object({ name: z.string().trim().min(2, 'Enter your name'), phone, email: z.email('Enter a valid email address').or(z.literal('')), message: z.string().trim().min(5, 'Write a short message') })
export function Contact() {
  const about = new URLSearchParams(useLocation().search).get('about')?.slice(0, 160)
  const f = useForm({ resolver: zodResolver(contact), defaultValues: { name: '', phone: '', email: '', message: about ? `I would like to know more about ${about}.` : '' } }), e = f.formState.errors, send = useMutation({ mutationFn: (v: z.infer<typeof contact>) => api('/contact', { method: 'POST', body: v }), onSuccess: () => f.reset(), onError: toast.bad })
  return <Copy of="contact"><div className="grid gap-12 lg:grid-cols-2 lg:gap-16">{send.isSuccess ? <Empty title="Message sent" body="We will call or write back during showroom hours." action={<Button variant="secondary" onClick={() => send.reset()}>Send another</Button>} /> : <form noValidate className="grid content-start gap-4 sm:grid-cols-2" onSubmit={f.handleSubmit((v) => send.mutate(v))}><Field label="Name" error={e.name?.message}><Input autoComplete="name" {...f.register('name')} /></Field><Field label="Phone" error={e.phone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" {...f.register('phone')} /></Field><Field label="Email" optional error={e.email?.message} className="sm:col-span-2"><Input type="email" autoComplete="email" {...f.register('email')} /></Field><Field label="Message" error={e.message?.message} className="sm:col-span-2"><Textarea rows={6} {...f.register('message')} /></Field><Button type="submit" size="lg" busy={send.isPending} className="sm:col-span-2 sm:justify-self-start">Send message</Button></form>}<Details /></div></Copy>
}
export function Showroom() {
  const view = useViewOnly()
  const { data } = useQuery({ queryKey: ['home'], queryFn: () => api<Home>('/home') }), shots = data?.banners.filter((b) => b.placement === 'gallery') ?? []
  return <Copy of="showroom"><div className="grid gap-12 lg:grid-cols-[2fr_1fr] lg:gap-16"><div className="columns-2 gap-3 md:gap-4">{shots.map((g, i) => <Img key={g.id} image={g.image} alt={g.image?.alt} ratio={i % 2 ? 1 : 3 / 4} sizes="(min-width: 1024px) 30vw, 48vw" className="mb-3 w-full rounded-lg md:mb-4" />)}</div><div><Details /><div className="mt-6 grid gap-3"><LinkButton to="/contact" size="lg">Arrange a visit</LinkButton>{!view && <LinkButton to="/quotation" size="lg" variant="secondary">Request a quotation</LinkButton>}</div></div></div></Copy>
}
export const NotFound = () => <Page title="Page not found" noindex><Empty title="That page has moved or never existed" action={<LinkButton to="/">Go to the homepage</LinkButton>} /></Page>
