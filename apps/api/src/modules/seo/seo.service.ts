/** Title, description and structured data for every public page. The one place search text is decided. */
import { and, asc, eq } from 'drizzle-orm'
import { fromPaise, stockUnitPricePaise, type Settings } from '@showroom/shared'
import { env } from '../../config/env.ts'
import { db, schema } from '../../db/client.ts'
import { findProduct } from '../catalog/catalog.repository.ts'
import { getSettings } from '../settings/settings.service.ts'

const { categories, collections, banners, mediaAssets, inventorySlabs } = schema, site = env.PUBLIC_WEB_URL.replace(/\/$/, '')
export type Seo = { status: number; title: string; heading: string; description: string; canonical: string; image: string | null; noindex: boolean; siteName: string; verification: string; jsonLd: object[]; links: { href: string; label: string }[] }
const abs = (u: string) => new URL(u, site).toString()
const clip = (s: string, n = 160) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` }
const inTown = (s: Settings, text: string) => (s.business.city && !text.toLowerCase().includes(s.business.city.toLowerCase()) ? `${text} in ${s.business.city}` : text)
/** The shop itself. Google's own rating is left out on purpose: marking up your own reviews is against its rules. */
export function shopLd(s: Settings, image: string | null) {
  const b = s.business, street = (b.city ? b.address.split(b.city)[0]! : b.address).replace(/[\s,]+$/, '') || b.address
  return { '@context': 'https://schema.org', '@type': 'HomeGoodsStore', '@id': `${site}/#shop`, name: b.name, ...(b.altName && { alternateName: b.altName }), description: b.tagline, url: `${site}/`, ...(image && { image }), ...(b.phone && { telephone: b.phone }), ...(b.email && { email: b.email }), ...(b.gstin && { taxID: b.gstin }), ...(b.mapUrl && { hasMap: b.mapUrl, sameAs: [b.mapUrl] }),
    ...(b.address && { address: { '@type': 'PostalAddress', streetAddress: street, ...(b.city && { addressLocality: b.city }), ...(b.state && { addressRegion: b.state }), ...(b.pincode && { postalCode: b.pincode }), addressCountry: 'IN' } }), ...(b.city && { areaServed: b.city }) }
}
const crumbs = (list: [string, string][]) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: site + path })) })

export async function seoFor(path: string): Promise<Seo> {
  const s = await getSettings(), b = s.business, clean = path.replace(/\/+$/, '') || '/', [, kind, slug, more] = clean.split('/')
  const make = (heading: string, o: Partial<Seo> = {}): Seo => ({ status: 200, title: `${heading} | ${b.name}`, heading, description: '', canonical: site + (clean === '/' ? '/' : clean), image: null, noindex: false, siteName: b.name, verification: s.seo.verification, jsonLd: [], links: [], ...o })
  const missing = () => make('Page not found', { status: 404, noindex: true })
  const cats = () => db.select({ id: categories.id, name: categories.name, slug: categories.slug, description: categories.description, parentId: categories.parentId, image: mediaAssets.secureUrl }).from(categories).leftJoin(mediaAssets, eq(mediaAssets.id, categories.imageId)).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder), asc(categories.name))
  const link = (c: { slug: string; name: string }) => ({ href: `/category/${c.slug}`, label: c.name })
  if (clean === '/') {
    const [[hero], all] = await Promise.all([db.select({ url: mediaAssets.secureUrl }).from(banners).innerJoin(mediaAssets, eq(mediaAssets.id, banners.imageId)).where(and(eq(banners.placement, 'hero'), eq(banners.isActive, true))).limit(1), cats()]), image = hero ? abs(hero.url) : null
    const heading = s.seo.homeTitle || inTown(s, 'Marble, granite and tiles')
    return make(heading, { title: s.seo.homeTitle || `${b.name} | ${heading}`, description: clip(s.seo.homeDescription || [b.tagline, b.address && `Visit us at ${b.address}`].filter(Boolean).join('. ')), image, jsonLd: [shopLd(s, image), { '@context': 'https://schema.org', '@type': 'WebSite', name: b.name, ...(b.altName && { alternateName: b.altName }), url: `${site}/` }], links: all.filter((c) => !c.parentId).map(link) })
  }
  if (kind === 'category' && slug && !more) {
    const all = await cats(), c = all.find((x) => x.slug === slug); if (!c) return missing()
    const parent = all.find((x) => x.id === c.parentId), heading = inTown(s, c.name)
    return make(heading, { description: clip([c.description, `See ${c.name.toLowerCase()} with prices and stock at ${b.name}${b.city ? `, ${b.city}` : ''}.`].filter(Boolean).join(' ')), image: c.image && abs(c.image), jsonLd: [crumbs([['Home', '/'], ...(parent ? [[parent.name, `/category/${parent.slug}`] as [string, string]] : []), [c.name, clean]])], links: all.filter((x) => x.parentId === c.id).map(link) })
  }
  if (kind === 'collection' && slug && !more) {
    const [c] = await db.select({ name: collections.name, description: collections.description, image: mediaAssets.secureUrl }).from(collections).leftJoin(mediaAssets, eq(mediaAssets.id, collections.imageId)).where(and(eq(collections.slug, slug), eq(collections.isActive, true)))
    return c ? make(c.name, { description: clip(c.description), image: c.image && abs(c.image), jsonLd: [crumbs([['Home', '/'], [c.name, clean]])] }) : missing()
  }
  if (kind === 'product' && slug && !more) {
    const p = await findProduct({ slug }); if (!p) return missing()
    const [slab] = p.tracksSlabs ? await db.select({ price: inventorySlabs.sellingPrice }).from(inventorySlabs).innerJoin(schema.productVariants, eq(schema.productVariants.id, inventorySlabs.variantId)).where(and(eq(schema.productVariants.productId, p.id), eq(inventorySlabs.status, 'available'))).orderBy(asc(inventorySlabs.sellingPrice)).limit(1) : []
    const v = p.variants[0], unit = v && !p.tracksSlabs ? stockUnitPricePaise(v) : null, price = slab?.price ?? (unit === null ? null : fromPaise(unit)), stocked = p.variants.some((x) => x.available > 0)
    const image = p.images[0] ? abs(p.images[0].url) : null
    return make(p.seoTitle || p.name, { heading: p.name, description: clip(p.seoDescription || [p.shortDescription, `See price and stock at ${b.name}${b.city ? `, ${b.city}` : ''}.`].filter(Boolean).join(' ')), image,
      jsonLd: [{ '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: p.sku, description: p.shortDescription || p.name, image: p.images.map((i) => abs(i.url)), category: p.category.name, ...(p.brand && { brand: { '@type': 'Brand', name: p.brand.name } }),
        ...(price !== null && { offers: { '@type': 'Offer', priceCurrency: 'INR', price, url: site + clean, availability: `https://schema.org/${stocked ? (s.shop.viewOnly ? 'InStoreOnly' : 'InStock') : 'OutOfStock'}`, seller: { '@id': `${site}/#shop` } } }) },
      crumbs([['Home', '/'], [p.category.name, `/category/${p.category.slug}`], [p.name, clean]])], links: [link(p.category)] })
  }
  const text = !slug && kind && kind in s.site.pageText ? s.site.pageText[kind as keyof Settings['site']['pageText']] : null
  if (!text) return missing()
  const local = kind === 'contact' || kind === 'showroom' || kind === 'about' || kind === 'products', heading = local ? inTown(s, text.title) : text.title
  return make(heading, { description: clip([text.intro, local && kind !== 'products' ? b.address : ''].filter(Boolean).join(' ') || b.tagline), jsonLd: [...(kind === 'contact' || kind === 'showroom' ? [shopLd(s, null)] : []), crumbs([['Home', '/'], [text.title, clean]])] })
}
