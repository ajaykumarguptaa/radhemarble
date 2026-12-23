import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { imageUrl } from './Img'
import { api, qs } from '@/lib/api'
import { useSettings } from '@/lib/hooks'
type Server = { title: string; description: string; canonical: string; image: string | null; noindex: boolean; siteName: string; jsonLd: object[] }
/** The API decides the search text, so the first page sent by the server and later pages always agree. The props stand in until it answers. React 19 lifts these tags into <head>. */
export function Seo({ title, description, image, noindex }: { title: string; description?: string; image?: string | null; noindex?: boolean }) {
  const name = useSettings()?.business.name ?? 'Radhe Marble', { pathname } = useLocation(), { data: d, isError } = useQuery({ queryKey: ['seo', pathname], queryFn: () => api<Server>(`/seo${qs({ path: pathname })}`), enabled: !noindex, staleTime: 300_000 })
  const full = d?.title ?? (title === name ? name : `${title} | ${name}`), about = d?.description || description, hide = noindex || d?.noindex, photo = image ? new URL(imageUrl(image, 1200, 1.91), window.location.origin).toString() : d?.image
  // The tags that came with the page step aside once these are in place.
  useEffect(() => { if (d || isError || noindex) document.querySelectorAll('[data-seo]').forEach((e) => e.remove()) }, [d, isError, noindex])
  return <><title>{full}</title>{about && <meta name="description" content={about.slice(0, 200)} />}{hide ? <meta name="robots" content="noindex" /> : <link rel="canonical" href={d?.canonical ?? window.location.origin + pathname} />}<meta property="og:title" content={full} /><meta property="og:type" content="website" />{about && <meta property="og:description" content={about.slice(0, 200)} />}{photo && <meta property="og:image" content={photo} />}{d?.jsonLd.map((x, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(x).replace(/</g, '\\u003c') }} />)}</>
}
