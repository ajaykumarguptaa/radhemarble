import { and, desc, eq, ilike, or, sql } from 'drizzle-orm'
import { db, schema, type Executor } from '../../db/client.ts'
import { imageStore } from '../../integrations/cloudinary.ts'
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.ts'
import { logger } from '../../utils/logger.ts'
import { like, paged, type PageQuery } from '../../utils/misc.ts'

const { mediaAssets } = schema
export const FOLDERS = ['products/tiles', 'products/marble', 'products/granite', 'products/faucets', 'products/sanitaryware', 'products/plumbing', 'products/slabs', 'products/other', 'stock', 'categories', 'brands', 'banners', 'collections', 'showroom', 'quotations'] as const
export type Folder = (typeof FOLDERS)[number]

/** Trusts the bytes, not the file name or the declared MIME type. */
export function assertImage(b: Buffer) {
  const hex = b.subarray(0, 4).toString('hex')
  const riff = b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
  const iso = b.subarray(4, 8).toString('latin1') === 'ftyp' && /avif|heic|heix|mif1/.test(b.subarray(8, 32).toString('latin1'))
  if (!(hex.startsWith('ffd8ff') || hex === '89504e47' || riff || iso)) throw badRequest('Only JPG, PNG, WebP, AVIF or HEIC images are allowed')
}
const discard = (publicId: string) => imageStore().destroy(publicId).catch((err) => logger.error({ err, publicId }, 'Orphaned Cloudinary asset'))

export async function uploadImage(buffer: Buffer, o: { folder: Folder; altText?: string; userId?: string }) {
  assertImage(buffer)
  const img = await imageStore().upload(buffer, `showroom/${o.folder}`)
  try {
    const [row] = await db.insert(mediaAssets).values({ ...img, provider: 'cloudinary', folder: `showroom/${o.folder}`, altText: o.altText ?? '', uploadedBy: o.userId }).returning()
    return row!
  } catch (e) { await discard(img.publicId); throw e }
}
/** Swaps the file behind an asset, so everything that references it follows. */
export async function replaceImage(id: string, buffer: Buffer) {
  assertImage(buffer)
  const [old] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id))
  if (!old) throw notFound('Image')
  const img = await imageStore().upload(buffer, old.folder)
  let row
  try {
    [row] = await db.update(mediaAssets).set({ ...img, provider: 'cloudinary' }).where(and(eq(mediaAssets.id, id), eq(mediaAssets.publicId, old.publicId))).returning()
    if (!row) throw conflict('This image was changed by someone else. Reload and try again.')
  } catch (e) { await discard(img.publicId); throw e }
  if (old.provider === 'cloudinary') await discard(old.publicId)
  return row
}
export async function imageUsage(id: string, ex: Executor = db) {
  const { rows } = await ex.execute<{ kind: string; name: string }>(sql`
    select 'Product' as kind, p.name from product_images i join products p on p.id = i.product_id where i.asset_id = ${id}
    union all select 'Category', name from categories where image_id = ${id}
    union all select 'Brand', name from brands where logo_id = ${id}
    union all select 'Collection', name from collections where image_id = ${id}
    union all select 'Banner', title from banners where image_id = ${id}
    union all select 'Slab', slab_number from inventory_slabs where image_id = ${id}
    union all select 'Stock movement', p.name from stock_movements m join product_variants v on v.id = m.variant_id join products p on p.id = v.product_id where m.image_id = ${id}
    union all select 'Quotation', q.number from quotation_attachments a join quotations q on q.id = a.quotation_id where a.asset_id = ${id}
    union all select 'Website', case key when 'home' then 'homepage' else 'logo' end from business_settings where key in ('home', 'site') and value::text like ${'%' + id + '%'}`)
  return rows
}
/** Places a photo can simply be taken off, and who may do so. Anything else is a record, or set in the Website editor. */
const DETACH = {
  Product: ['catalog.manage', (id: string) => sql`delete from product_images where asset_id = ${id}`], Category: ['catalog.manage', (id: string) => sql`update categories set image_id = null where image_id = ${id}`],
  Brand: ['catalog.manage', (id: string) => sql`update brands set logo_id = null where logo_id = ${id}`], Slab: ['catalog.manage', (id: string) => sql`update inventory_slabs set image_id = null where image_id = ${id}`],
  Collection: ['content.manage', (id: string) => sql`update collections set image_id = null where image_id = ${id}`], Banner: ['content.manage', (id: string) => sql`update banners set image_id = null where image_id = ${id}`],
} as const
/** `places` is how many uses staff were shown and agreed to. If that has changed, nothing is deleted. */
export async function deleteImage(id: string, o: { places: number; may: (p: 'catalog.manage' | 'content.manage') => boolean } = { places: 0, may: () => false }) {
  // The row goes before the file: foreign keys catch a reference added since the check, and a
  // Cloudinary failure rolls everything back.
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: mediaAssets.id }).from(mediaAssets).where(eq(mediaAssets.id, id)).for('update')
    if (!found) throw notFound('Image')
    const usage = await imageUsage(id, tx), names = (l: typeof usage) => l.slice(0, 3).map((u) => `${u.kind.toLowerCase()} "${u.name}"`).join(', ')
    const fixed = usage.filter((u) => !(u.kind in DETACH))
    if (fixed.length) throw conflict(`Still used by ${names(fixed)}`, 'in_use')
    if (usage.length !== o.places) throw conflict(o.places ? 'Where this image is used has changed. Check again.' : `Still used by ${names(usage)}`, 'in_use')
    for (const kind of new Set(usage.map((u) => u.kind as keyof typeof DETACH))) { const [perm, off] = DETACH[kind]; if (!o.may(perm)) throw forbidden(); await tx.execute(off(id)) }
    const [row] = await tx.delete(mediaAssets).where(eq(mediaAssets.id, id)).returning()
    if (row!.provider === 'cloudinary') await imageStore().destroy(row!.publicId)
    return usage
  })
}
export async function listImages(q: PageQuery & { folder?: string }) {
  const where = and(
    q.folder ? sql`${mediaAssets.folder} like ${'showroom/' + q.folder + '%'}` : undefined,
    q.q ? or(ilike(mediaAssets.altText, like(q.q)), ilike(mediaAssets.publicId, like(q.q))) : undefined)
  const [items, total] = await Promise.all([
    db.select().from(mediaAssets).where(where).orderBy(desc(mediaAssets.createdAt), mediaAssets.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.$count(mediaAssets, where)])
  return paged(items, total, q)
}
