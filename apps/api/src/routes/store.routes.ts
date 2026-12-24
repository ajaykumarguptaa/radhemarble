/** Public storefront and signed-in customer endpoints. */
import { Router, type Request, type RequestHandler } from 'express'
import { and, asc, count, desc, eq, sql } from 'drizzle-orm'
import multer from 'multer'
import { z } from 'zod'
import { PAYMENT_METHODS } from '@showroom/shared'
import { env } from '../config/env.ts'
import { db, schema } from '../db/client.ts'
import { getProvider } from '../integrations/payments.ts'
import { actor, CART_COOKIE, cookieOptions, requireUser } from '../middleware/auth.ts'
import { limiter } from '../middleware/http.ts'
import * as cart from '../modules/cart/cart.service.ts'
import { findFacets, findProduct, findProducts, imageJson } from '../modules/catalog/catalog.repository.ts'
import { trackSearch, trackView } from '../modules/admin/insights.service.ts'
import { publicSlabs } from '../modules/inventory/inventory.service.ts'
import { deleteImage, uploadImage } from '../modules/media/media.service.ts'
import * as orders from '../modules/orders/orders.service.ts'
import { quotationPdf } from '../modules/quotations/quotation-pdf.ts'
import * as quotes from '../modules/quotations/quotations.service.ts'
import { googleReviews } from '../integrations/google-places.ts'
import { seoFor } from '../modules/seo/seo.service.ts'
import { getSettings, withImages } from '../modules/settings/settings.service.ts'
import { badRequest, conflict, notFound, unauthorized, viewOnly } from '../utils/errors.ts'
import { pageQuery, paged, phoneInput, qtyInput, slugParam, uuidParam } from '../utils/misc.ts'

const { categories, reviews, users, wishlists, wishlistItems, userAddresses, products, orderItems, productVariants } = schema
const o = schema.orders
export const storeRoutes = Router()
const r = storeRoutes
/** In view-only mode every customer action is refused here, whatever the page shows. Admin routes are separate. */
const ordering: RequestHandler = async (_req, _res, next) => next((await getSettings()).shop.viewOnly ? viewOnly() : undefined)
r.use(['/cart', '/checkout', '/orders', '/quotations', '/addresses', '/wishlist', '/newsletter'], ordering)
/** Browsers always revalidate (cheap, via ETag) so edited prices and settings show at once; only a shared cache may hold a copy. */
const publicCache = (seconds: number): RequestHandler => (_q, s, n) => { s.set('Cache-Control', `public, max-age=0, must-revalidate, s-maxage=${seconds}`); n() }
const csv = z.preprocess((v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v), z.array(z.string().max(100)).max(30).optional())
const flag = z.enum(['1', 'true']).transform(() => true).optional()

r.get('/settings', publicCache(60), async (_req, res) => {
  const all = await withImages(await getSettings())
  const { dues: _private, ...s } = all
  res.json({ ...s, checkout: { pricesIncludeTax: s.checkout.pricesIncludeTax, deliveryCharge: s.checkout.deliveryCharge, freeDeliveryAbove: s.checkout.freeDeliveryAbove }, quotation: { allowGuests: s.quotation.allowGuests }, pages: { faq: s.pages.faq } })
})
r.get('/seo', publicCache(60), async (req, res) => { res.json(await seoFor(z.string().startsWith('/').max(300).parse(req.query.path))) })
/** Google forbids storing its reviews, so this answer is never cached. */
r.get('/google-reviews', async (_req, res) => { res.json({ live: await googleReviews((await getSettings()).google.placeId) }) })
r.get('/pages/:key', publicCache(60), async (req, res) => {
  const key = z.enum(['about', 'privacy', 'terms']).parse(req.params.key)
  res.json({ body: (await getSettings()).pages[key] })
})
r.get('/categories', publicCache(60), async (_req, res) => {
  const { rows } = await db.execute(sql`select c.id, c.parent_id as "parentId", c.name, c.slug, c.description, ${imageJson('m')} as image,
    (with recursive t as (select c.id union select k.id from categories k join t on k.parent_id = t.id) select count(*)::int from products p where p.category_id in (select id from t) and p.status = 'active' and p.deleted_at is null) as "productCount"
    from categories c left join media_assets m on m.id = c.image_id where c.is_active order by c.sort_order, c.name`)
  res.json(rows)
})
r.get('/brands', publicCache(60), async (_req, res) => {
  const { rows } = await db.execute(sql`select b.id, b.name, b.slug, b.description, b.is_featured as "isFeatured", ${imageJson('m')} as image, (select count(*)::int from products p where p.brand_id = b.id and p.status = 'active' and p.deleted_at is null) as "productCount" from brands b left join media_assets m on m.id = b.logo_id where b.is_active order by b.name`)
  res.json(rows)
})
r.get('/collections', publicCache(60), async (_req, res) => {
  const { rows } = await db.execute(sql`select c.id, c.name, c.slug, c.description, c.is_featured as "isFeatured", ${imageJson('m')} as image from collections c left join media_assets m on m.id = c.image_id where c.is_active order by c.sort_order, c.name`)
  res.json(rows)
})
const listQuery = pageQuery.extend({
  category: z.string().max(200).optional(), collection: z.string().max(200).optional(), brand: csv, finish: csv, colour: csv, material: csv,
  minPrice: z.coerce.number().min(0).optional(), maxPrice: z.coerce.number().min(0).optional(), inStock: flag, featured: flag, isNew: flag,
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name', 'popular']).optional(),
})
r.get('/products', publicCache(20), async (req, res) => {
  const q = listQuery.parse(req.query)
  const { items, total } = await findProducts(q)
  res.json(paged(items, total, q))
})
r.get('/facets', publicCache(60), async (req, res) => { res.json(await findFacets(listQuery.pick({ q: true, category: true, collection: true, featured: true, isNew: true }).parse(req.query))) })
r.get('/home', publicCache(30), async (_req, res) => {
  const list = (f: object, pageSize = 8) => findProducts({ page: 1, pageSize, ...f }).then((x) => x.items)
  const [banners, marble, testimonials] = await Promise.all([
    db.execute(sql`select b.id, b.placement, b.eyebrow, b.title, b.subtitle, b.cta_label as "ctaLabel", b.cta_href as "ctaHref", ${imageJson('m')} as image from banners b left join media_assets m on m.id = b.image_id where b.is_active order by b.sort_order, b.created_at`),
    list({ category: 'marble' }, 6),
    db.execute(sql`select r.id, r.rating, r.title, r.body, split_part(u.name, ' ', 1) as author, p.name as product, p.slug from reviews r join users u on u.id = r.user_id join products p on p.id = r.product_id where r.status = 'approved' and r.is_featured order by r.created_at desc limit 6`)])
  res.json({ banners: banners.rows, marble, testimonials: testimonials.rows })
})
r.get('/products/:slug', publicCache(15), async (req, res) => {
  const p = await findProduct(slugParam.parse(req.params))
  if (!p) throw notFound('Product')
  const [slabs, rev, stats, related] = await Promise.all([
    p.tracksSlabs ? publicSlabs(p.id) : [],
    db.select({ id: reviews.id, rating: reviews.rating, title: reviews.title, body: reviews.body, verified: reviews.isVerifiedPurchase, createdAt: reviews.createdAt, author: sql<string>`split_part(${users.name}, ' ', 1)` }).from(reviews).innerJoin(users, eq(users.id, reviews.userId)).where(and(eq(reviews.productId, p.id), eq(reviews.status, 'approved'))).orderBy(desc(reviews.createdAt)).limit(20),
    db.select({ n: count(), avg: sql<number | null>`round(avg(${reviews.rating}), 1)::float8` }).from(reviews).where(and(eq(reviews.productId, p.id), eq(reviews.status, 'approved'))),
    findProducts({ page: 1, pageSize: 5, category: p.category.slug })])
  const { createdAt: _c, deletedAt: _d, updatedAt: _u, ...pub } = p
  res.json({ ...pub, variants: p.variants.map(({ minStock: _m, createdAt: _a, updatedAt: _b, ...v }) => v), slabs, reviews: rev, reviewCount: stats[0]!.n, rating: stats[0]!.avg, related: related.items.filter((x) => x.id !== p.id).slice(0, 4) })
})
r.post('/products/:slug/reviews', ordering, requireUser, limiter(10, 60), async (req, res) => {
  const i = z.object({ rating: z.number().int().min(1).max(5), title: z.string().trim().max(120).default(''), body: z.string().trim().min(10, 'Please write at least 10 characters').max(2000) }).parse(req.body)
  const p = await findProduct(slugParam.parse(req.params))
  if (!p) throw notFound('Product')
  const bought = await db.select({ x: o.id }).from(o).innerJoin(orderItems, eq(orderItems.orderId, o.id)).innerJoin(productVariants, eq(productVariants.id, orderItems.variantId)).where(and(eq(o.userId, actor(req).id), eq(o.status, 'delivered'), eq(productVariants.productId, p.id))).limit(1)
  const [row] = await db.insert(reviews).values({ ...i, productId: p.id, userId: actor(req).id, isVerifiedPurchase: bought.length > 0 }).onConflictDoNothing().returning()
  if (!row) throw conflict('You have already reviewed this product')
  res.status(201).json({ status: row.status })
})
r.post('/newsletter', limiter(10, 60), async (req, res) => {
  const i = z.object({ email: z.email('Enter a valid email address') }).parse(req.body)
  if (!(await getSettings()).home.newsletterEnabled) throw badRequest('The newsletter is not open right now')
  await db.insert(schema.newsletterSubscribers).values(i).onConflictDoNothing(); res.status(204).end()
})
/** Anonymous daily counts for the admin dashboard. Staff browsing is left out. */
r.post('/track', limiter(120, 10), async (req, res) => {
  const i = z.union([z.object({ product: z.string().min(1).max(200) }), z.object({ search: z.string().max(200) })]).parse(req.body)
  if (!req.user?.role) await ('product' in i ? trackView(i.product) : trackSearch(i.search))
  res.status(204).end()
})
r.post('/contact', limiter(10, 60), async (req, res) => {
  const i = z.object({ name: z.string().trim().min(2).max(120), phone: phoneInput, email: z.email().optional().or(z.literal('').transform(() => undefined)), message: z.string().trim().min(5).max(3000) }).parse(req.body)
  await db.insert(schema.contactEnquiries).values(i); res.status(204).end()
})

// Cart: owned by the account, or by an anonymous httpOnly cookie before sign-in.
const owner = (req: Request) => (req.user ? { userId: req.user.id } : { token: req.cookies?.[CART_COOKIE] as string | undefined })
r.get('/cart', async (req, res) => { res.json(await cart.viewCart(owner(req))) })
r.post('/cart/items', async (req, res) => {
  const i = z.object({ variantId: z.uuid(), slabId: z.uuid().nullish(), quantity: qtyInput.default(1) }).parse(req.body)
  const c = await cart.ensureCart(owner(req))
  if (c.token) res.cookie(CART_COOKIE, c.token, cookieOptions(60))
  await cart.addItem(c.cart.id, i)
  res.status(201).json(await cart.viewCart(req.user ? { userId: req.user.id } : { token: c.token ?? req.cookies[CART_COOKIE] }))
})
const mine = async (req: Request) => { const c = await cart.findCart(owner(req)); if (!c) throw notFound('Cart'); return c.id }
r.patch('/cart/items/:id', async (req, res) => {
  await cart.setQuantity(await mine(req), uuidParam.parse(req.params).id, z.object({ quantity: qtyInput }).parse(req.body).quantity); res.json(await cart.viewCart(owner(req)))
})
r.delete('/cart/items/:id', async (req, res) => { await cart.removeItem(await mine(req), uuidParam.parse(req.params).id); res.json(await cart.viewCart(owner(req))) })

export const addressInput = z.object({
  name: z.string().trim().min(2).max(120), phone: phoneInput, line1: z.string().trim().min(3).max(200), line2: z.string().trim().max(200).nullish(),
  city: z.string().trim().min(2).max(80), state: z.string().trim().min(2).max(80), pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Enter a 6 digit PIN code'),
})
r.get('/checkout/options', async (_req, res) => { res.json(await orders.paymentOptions()) })
r.post('/orders', requireUser, limiter(30, 15), async (req, res) => {
  const i = z.object({ shippingAddress: addressInput, billingAddress: addressInput.optional(), paymentMethod: z.enum(PAYMENT_METHODS), notes: z.string().trim().max(1000).optional(), idempotencyKey: z.uuid(), expectedTotal: z.string().max(20).optional() }).parse(req.body)
  res.status(201).json(await orders.placeOrder(actor(req), { ...i, phone: i.shippingAddress.phone }))
})
r.get('/orders', requireUser, async (req, res) => { res.json(await orders.listOrders({ ...pageQuery.parse(req.query), userId: actor(req).id })) })
r.get('/orders/:id', requireUser, async (req, res) => { res.json(await orders.getOrder(uuidParam.parse(req.params).id, actor(req).id)) })
r.post('/orders/:id/cancel', requireUser, async (req, res) => { await orders.changeStatus(uuidParam.parse(req.params).id, 'cancelled', actor(req).id, { ownerId: actor(req).id, note: 'Cancelled by customer' }); res.status(204).end() })
r.post('/orders/:id/pay', requireUser, async (req, res) => { res.json(await orders.startOnlinePayment(uuidParam.parse(req.params).id, actor(req).id)) })
export const returnInput = z.object({ reason: z.string().trim().min(5).max(1000), items: z.array(z.object({ orderItemId: z.uuid(), quantity: qtyInput })).min(1) })
r.post('/orders/:id/returns', requireUser, async (req, res) => { res.status(201).json(await orders.requestReturn(uuidParam.parse(req.params).id, actor(req).id, returnInput.parse(req.body), actor(req).id)) })

// Quotations: multipart, because customers can attach reference photographs.
const photos = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 5 } }).array('photos', 5)
r.post('/quotations', limiter(10, 60), photos, async (req, res) => {
  if (!req.user && !(await getSettings()).quotation.allowGuests) throw unauthorized('Please sign in to request a quotation')
  let raw: unknown
  try { raw = JSON.parse(String(req.body?.payload)) } catch { throw badRequest('Malformed request') }
  const i = z.object({
    name: z.string().trim().min(2).max(120), phone: phoneInput, email: z.email().nullish().or(z.literal('').transform(() => null)), city: z.string().trim().max(80).nullish(), projectDetails: z.string().trim().max(5000).default(''),
    items: z.array(z.object({ variantId: z.uuid(), slabId: z.uuid().nullish(), quantity: qtyInput })).max(100).default([]),
  }).refine((x) => x.items.length || x.projectDetails.length >= 10, 'Add products or describe your project').parse(raw)
  const files = (req.files as Express.Multer.File[] | undefined) ?? []
  const assets: string[] = []
  try {
    for (const f of files) assets.push((await uploadImage(f.buffer, { folder: 'quotations', altText: `Reference from ${i.name}`, userId: req.user?.id })).id)
    res.status(201).json(await quotes.requestQuotation(i, req.user?.id, assets))
  } catch (e) { await Promise.allSettled(assets.map((a) => deleteImage(a))); throw e }
})
r.get('/quotations', requireUser, async (req, res) => { res.json(await quotes.listQuotations({ ...pageQuery.parse(req.query), userId: actor(req).id })) })
r.get('/quotations/:id', requireUser, async (req, res) => { res.json(await quotes.getQuotation(uuidParam.parse(req.params).id, actor(req).id)) })
r.post('/quotations/:id/respond', requireUser, async (req, res) => {
  const i = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).optional() }).parse(req.body)
  await quotes.changeQuoteStatus(uuidParam.parse(req.params).id, i.decision, actor(req).id, i.note, actor(req).id); res.status(204).end()
})
r.get('/quotations/:id/pdf', requireUser, async (req, res) => {
  const q = await quotes.getQuotation(uuidParam.parse(req.params).id, actor(req).id)
  if (!q.pricesVisible) throw conflict('This quotation is still being prepared')
  res.type('application/pdf').attachment(`${q.number}.pdf`); quotationPdf(q, await getSettings()).pipe(res)
})

// Account
r.get('/addresses', requireUser, async (req, res) => { res.json(await db.select().from(userAddresses).where(eq(userAddresses.userId, actor(req).id)).orderBy(desc(userAddresses.isDefault), asc(userAddresses.createdAt))) })
const saveAddress = async (userId: string, body: unknown, id?: string) => {
  const i = addressInput.extend({ label: z.string().trim().min(1).max(40).default('Home'), isDefault: z.boolean().default(false) }).parse(body)
  return db.transaction(async (tx) => {
    const mineWhere = eq(userAddresses.userId, userId)
    const first = !id && (await tx.$count(userAddresses, mineWhere)) === 0
    if (i.isDefault) await tx.update(userAddresses).set({ isDefault: false }).where(mineWhere)
    const [row] = id ? await tx.update(userAddresses).set(i).where(and(eq(userAddresses.id, id), mineWhere)).returning() : await tx.insert(userAddresses).values({ ...i, userId, isDefault: i.isDefault || first }).returning()
    if (!row) throw notFound('Address')
    return row
  })
}
r.post('/addresses', requireUser, async (req, res) => { res.status(201).json(await saveAddress(actor(req).id, req.body)) })
r.put('/addresses/:id', requireUser, async (req, res) => { res.json(await saveAddress(actor(req).id, req.body, uuidParam.parse(req.params).id)) })
r.delete('/addresses/:id', requireUser, async (req, res) => { await db.delete(userAddresses).where(and(eq(userAddresses.id, uuidParam.parse(req.params).id), eq(userAddresses.userId, actor(req).id))); res.status(204).end() })
r.get('/wishlist', requireUser, async (req, res) => {
  const ids = (await db.select({ id: wishlistItems.productId }).from(wishlistItems).innerJoin(wishlists, eq(wishlists.id, wishlistItems.wishlistId)).where(eq(wishlists.userId, actor(req).id)).orderBy(desc(wishlistItems.createdAt)).limit(200)).map((x) => x.id)
  const { items } = await findProducts({ page: 1, pageSize: 200, ids })
  res.json(ids.flatMap((id) => items.find((p) => p.id === id) ?? []))
})
r.put('/wishlist/:id', requireUser, async (req, res) => {
  const { id } = uuidParam.parse(req.params), userId = actor(req).id
  if (!(await db.$count(products, eq(products.id, id)))) throw notFound('Product')
  await db.insert(wishlists).values({ userId }).onConflictDoNothing()
  const [w] = await db.select().from(wishlists).where(eq(wishlists.userId, userId))
  await db.insert(wishlistItems).values({ wishlistId: w!.id, productId: id }).onConflictDoNothing(); res.status(204).end()
})
r.delete('/wishlist/:id', requireUser, async (req, res) => {
  await db.execute(sql`delete from wishlist_items where product_id = ${uuidParam.parse(req.params).id} and wishlist_id = (select id from wishlists where user_id = ${actor(req).id})`); res.status(204).end()
})

/** Mounted before the JSON parser and the CSRF guard: gateways sign the raw body. */
export const webhookHandler = async (req: Request, res: import('express').Response) => {
  const provider = getProvider(String(req.params.provider))
  await orders.recordVerifiedPayment(provider.name, await provider.verifyWebhook(req.body as Buffer, req.headers)); res.status(204).end()
}
export async function sitemap(_req: Request, res: import('express').Response) {
  const [ps, cs, cols] = await Promise.all([
    db.select({ slug: products.slug, at: products.updatedAt }).from(products).where(and(eq(products.status, 'active'), sql`deleted_at is null`)).limit(45_000),
    db.select({ slug: categories.slug }).from(categories).where(eq(categories.isActive, true)), db.select({ slug: schema.collections.slug }).from(schema.collections).where(eq(schema.collections.isActive, true))])
  const url = (path: string, at?: Date) => `<url><loc>${env.PUBLIC_WEB_URL}${path}</loc>${at ? `<lastmod>${at.toISOString()}</lastmod>` : ''}</url>`
  const pages = ['/', '/products', '/categories', '/brands', '/showroom', '/about', '/contact', '/calculator', '/faq', ...((await getSettings()).shop.viewOnly ? [] : ['/quotation'])].map((p) => url(p))
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...pages, ...cs.map((c) => url(`/category/${c.slug}`)), ...cols.map((c) => url(`/collection/${c.slug}`)), ...ps.map((p) => url(`/product/${p.slug}`, p.at))].join('')}</urlset>`)
}
