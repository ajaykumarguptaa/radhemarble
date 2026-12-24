import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AnimatedText, Stagger } from './motion'
import { btn, Rating } from './ui'
import { api } from '@/lib/api'
import { useSettings } from '@/lib/hooks'
type Live = { rating: number; count: number; url?: string; writeUrl?: string; reviews: { author: string; authorUrl?: string; avatar?: string; rating: number; when: string; text: string; url?: string }[] }
const out = { target: '_blank', rel: 'noreferrer' } as const
/** Asked for only when someone scrolls near it, because each request to Google counts. Without a live answer it links to the listing and shows no numbers. */
export function GoogleReviews({ title, body }: { title: string; body?: string }) {
  const map = useSettings()?.business.mapUrl, box = useRef<HTMLElement>(null), [near, setNear] = useState(false)
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e!.isIntersecting) { setNear(true); o.disconnect() } }, { rootMargin: '400px' }); if (box.current) o.observe(box.current); return () => o.disconnect() }, [])
  const { data } = useQuery({ queryKey: ['google-reviews'], queryFn: () => api<{ live: Live | null }>('/google-reviews'), enabled: near, staleTime: Infinity, retry: false }), g = data?.live, all = g?.url ?? map
  if (!all && !g) return null
  return <section ref={box} className="wrap mt-20 md:mt-28"><div className="rounded-xl bg-sand p-6 sm:p-10 lg:p-12"><div className={`flex flex-wrap justify-between gap-x-8 gap-y-6 ${g ? 'items-end' : 'items-center'}`}><div className="max-w-2xl"><AnimatedText className="title" text={title} />{body && <p className="mt-4 text-muted md:text-lg">{body}</p>}{g ? <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1"><span className="tnum font-display text-5xl leading-none">{g.rating.toFixed(1)}</span><span><span className="block text-xl"><Rating value={g.rating} /></span><span className="text-muted">{g.count} {g.count === 1 ? 'review' : 'reviews'} on <span translate="no">Google Maps</span></span></span></p> : <p className="mt-3 text-muted">Read what customers have written about us, or add your own.</p>}</div>
    <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">{g?.writeUrl && <a {...out} className={btn({ size: 'lg' })} href={g.writeUrl}>Write a review</a>}<a {...out} className={`${btn({ size: 'lg', variant: 'secondary' })} max-sm:px-3`} href={all}>{g ? 'Read all reviews' : 'See us on Google Maps'}<ArrowUpRight aria-hidden className="size-4" /></a></div></div>
    {!!g?.reviews.length && <Stagger as="ul" className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{g.reviews.map((r, i) => <li key={i} className="flex flex-col rounded-lg border border-line bg-card p-6"><div className="flex items-center gap-3">{r.avatar && <img src={r.avatar} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" className="size-10 rounded-full" />}<div className="min-w-0">{r.authorUrl ? <a {...out} href={r.authorUrl} className="flex min-h-11 items-center font-semibold"><span className="ln">{r.author}</span></a> : <p className="font-semibold">{r.author}</p>}</div></div><p className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-muted"><Rating value={r.rating} />{r.when}</p>{r.text && <p className="mt-3 flex-1 whitespace-pre-line break-words">{r.text}</p>}{r.url && <a {...out} href={r.url} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted" translate="no"><span className="ln ln-rest">Google Maps</span><ArrowUpRight aria-hidden className="size-3.5" /></a>}</li>)}</Stagger>}</div></section>
}
