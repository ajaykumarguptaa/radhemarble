import { Layers } from 'lucide-react'
import { useState } from 'react'
import type { Image } from '@/lib/types'
const WIDTHS = [240, 400, 640, 900, 1280, 1800]
/** Cloudinary crops, compresses and picks AVIF or WebP on delivery. */
export function imageUrl(url: string, w: number, ratio?: number) {
  const h = ratio ? Math.round(w / ratio) : undefined
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) return url.replace('/upload/', `/upload/f_auto,q_auto,w_${w}${h ? `,h_${h},c_fill,g_auto` : ',c_limit'}/`)
  if (url.startsWith('https://images.unsplash.com')) return `${url}?auto=format&q=70&w=${w}${h ? `&h=${h}&fit=crop` : ''}`
  return url
}
export function Img({ image, alt, ratio, sizes, className = '', eager, fit = 'cover' }: { image?: Pick<Image, 'url' | 'alt'> | string | null; alt?: string; ratio?: number; sizes: string; className?: string; eager?: boolean; fit?: 'cover' | 'contain' }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = typeof image === 'string' ? image : image?.url
  if (!src || failed === src) return <span className={`grid place-items-center bg-sand text-soft ${className}`} style={{ aspectRatio: ratio }}><Layers aria-hidden className="size-7" strokeWidth={1.25} />{alt && <span className="sr-only">{alt}, no photo yet</span>}</span>
  const dynamic = imageUrl(src, 1) !== src
  return <img src={imageUrl(src, 900, ratio)} srcSet={dynamic ? WIDTHS.map((w) => `${imageUrl(src, w, ratio)} ${w}w`).join(', ') : undefined} sizes={dynamic ? sizes : undefined} alt={alt ?? (typeof image === 'object' ? image?.alt : '') ?? ''} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding="async" onError={() => setFailed(src)} className={`bg-sand ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`} style={{ aspectRatio: ratio }} />
}
