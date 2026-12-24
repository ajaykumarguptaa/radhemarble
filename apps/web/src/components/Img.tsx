import { Layers } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Image } from '@/lib/types'
import { still } from './motion'
const WIDTHS = [240, 400, 640, 900, 1280, 1800]
/** Cloudinary crops, compresses and picks AVIF or WebP on delivery. */
export function imageUrl(url: string, w: number, ratio?: number) {
  const h = ratio ? Math.round(w / ratio) : undefined
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) return url.replace('/upload/', `/upload/f_auto,q_auto,w_${w}${h ? `,h_${h},c_fill,g_auto` : ',c_limit'}/`)
  if (url.startsWith('https://images.unsplash.com')) return `${url}?auto=format&q=70&w=${w}${h ? `&h=${h}&fit=crop` : ''}`
  return url
}
type ImgProps = { image?: Pick<Image, 'url' | 'alt'> | string | null; alt?: string; ratio?: number; sizes: string; className?: string; eager?: boolean; fit?: 'cover' | 'contain'
  /** Fades a lazy photo in once it has loaded. Ignored with `eager`. */ soft?: boolean
  /** Fetched before the other photos. Follows `eager` unless set. */ priority?: boolean
  /** Words shown when there is no photo. */ caption?: string }
export function Img({ image, alt, ratio, sizes, className = '', eager, fit = 'cover', soft, priority = eager, caption }: ImgProps) {
  const [failed, setFailed] = useState<string | null>(null), ref = useRef<HTMLImageElement>(null), fades = soft && !eager
  const src = typeof image === 'string' ? image : image?.url
  // Visible unless this runs, and never hidden for more than 4 seconds.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !fades || el.complete || still()) return
    const show = () => { clearTimeout(late); el.removeAttribute('data-soft') }, late = setTimeout(show, 4000)
    el.setAttribute('data-soft', ''); el.addEventListener('load', show); el.addEventListener('error', show)
    return () => { show(); el.removeEventListener('load', show); el.removeEventListener('error', show) }
  }, [src, fades])
  if (!src || failed === src) return <span className={`grid place-items-center bg-sand text-soft ${caption ? 'content-center gap-2' : ''} ${className}`} style={{ aspectRatio: ratio }}><Layers aria-hidden className="size-7" strokeWidth={1.25} />{caption ? <span className="text-sm text-muted">{caption}</span> : alt && <span className="sr-only">{alt}, no photo yet</span>}</span>
  const dynamic = imageUrl(src, 1) !== src
  return <img ref={ref} src={imageUrl(src, 900, ratio)} srcSet={dynamic ? WIDTHS.map((w) => `${imageUrl(src, w, ratio)} ${w}w`).join(', ') : undefined} sizes={dynamic ? sizes : undefined} alt={alt ?? (typeof image === 'object' ? image?.alt : '') ?? ''} loading={eager ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" onError={() => setFailed(src)} className={`${fades ? 'img-soft ' : ''}bg-sand ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`} style={{ aspectRatio: ratio }} />
}
