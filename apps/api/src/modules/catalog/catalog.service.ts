import { and, eq, notInArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { PRICE_UNITS, STOCK_UNITS } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { moneyInput, slugify } from '../../utils/misc.ts'

const { products, productVariants, productSpecifications, productImages, inventory } = schema
const opt = (max = 200) => z.string().trim().max(max).nullish().transform((v) => v || null)
const optNum = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().positive().max(1_000_000).nullable())
const variantInput = z.object({
  id: z.uuid().optional(), sku: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(160),
  size: opt(), colour: opt(), finish: opt(), thickness: opt(), design: opt(), packaging: opt(),
  lengthMm: optNum, widthMm: optNum, weightKg: optNum, coverageSqft: optNum, piecesPerUnit: optNum.transform((n) => (n === null ? null : Math.round(n))),
  price: z.preprocess((v) => (v === '' || v === undefined ? null : v), moneyInput.nullable()), priceUnit: z.enum(PRICE_UNITS), discountPercent: z.coerce.number().min(0).max(100).default(0),
  stockUnit: z.enum(STOCK_UNITS), minStock: z.coerce.number().min(0).default(0), isActive: z.boolean().default(true),
}).superRefine((v, c) => {
  if (v.priceUnit !== 'quote' && v.price === null) c.addIssue({ code: 'custom', path: ['price'], message: 'Enter a price, or choose "Price on request"' })
  if ((v.priceUnit === 'sqft' || v.priceUnit === 'sqm') && ['box', 'piece'].includes(v.stockUnit) && !v.coverageSqft) c.addIssue({ code: 'custom', path: ['coverageSqft'], message: 'Area pricing needs the sq ft covered by one stock unit' })
})
export const productInput = z.object({
  name: z.string().trim().min(2).max(200), slug: z.string().trim().max(200).optional(), sku: z.string().trim().min(1).max(60),
  categoryId: z.uuid(), brandId: z.uuid().nullish().transform((v) => v ?? null),
  shortDescription: z.string().trim().max(400).default(''), description: z.string().trim().max(10_000).default(''),
  material: opt(), colour: opt(), finish: opt(), hsnCode: opt(20), taxRate: z.coerce.number().min(0).max(100).default(18), tracksSlabs: z.boolean().default(false),
  isFeatured: z.boolean().default(false), isNewArrival: z.boolean().default(false), status: z.enum(['draft', 'active', 'archived']).default('draft'), seoTitle: opt(), seoDescription: opt(400),
  specifications: z.array(z.object({ name: z.string().trim().min(1).max(80), value: z.string().trim().min(1).max(400) })).max(60).default([]),
  imageIds: z.array(z.uuid()).max(20).default([]), variants: z.array(variantInput).min(1, 'Add at least one variant').max(200),
}).superRefine((p, c) => p.variants.forEach((v, i) => {
  if ((v.stockUnit === 'slab') !== p.tracksSlabs) c.addIssue({ code: 'custom', path: ['variants', i, 'stockUnit'], message: 'Slab-tracked products must be stocked in slabs, and only they can be' })
}))
export type ProductInput = z.infer<typeof productInput>

export async function saveProduct(input: ProductInput, id?: string, within?: Tx) {
  const { variants, specifications, imageIds, ...fields } = input
  const values = { ...fields, slug: slugify(input.slug || input.name) }
  if (!values.slug) throw badRequest('Enter a name that contains letters or numbers')
  const run = async (tx: Tx) => {
    let productId = id
    if (id) {
      const [row] = await tx.update(products).set(values).where(and(eq(products.id, id), sql`deleted_at is null`)).returning({ id: products.id })
      if (!row) throw notFound('Product')
    } else productId = (await tx.insert(products).values(values).returning({ id: products.id }))[0]!.id
    await tx.delete(productSpecifications).where(eq(productSpecifications.productId, productId!))
    if (specifications.length) await tx.insert(productSpecifications).values(specifications.map((s, i) => ({ ...s, productId: productId!, sortOrder: i })))
    await tx.delete(productImages).where(eq(productImages.productId, productId!))
    if (imageIds.length) await tx.insert(productImages).values([...new Set(imageIds)].map((assetId, i) => ({ assetId, productId: productId!, sortOrder: i })))
    await saveVariants(tx, productId!, variants)
    return productId!
  }
  return within ? run(within) : db.transaction(run)
}
async function saveVariants(tx: Tx, productId: string, variants: ProductInput['variants']) {
  const existing = await tx.select().from(productVariants).where(eq(productVariants.productId, productId))
  const keep = variants.flatMap((v) => (v.id ? [v.id] : []))
  if (keep.some((k) => !existing.some((e) => e.id === k))) throw badRequest('A variant does not belong to this product')
  for (const old of existing.filter((e) => !keep.includes(e.id))) {
    // Remove it if nothing refers to it; otherwise retire it so history stays intact.
    try { await tx.transaction((sp) => sp.delete(productVariants).where(eq(productVariants.id, old.id))) }
    catch { await tx.update(productVariants).set({ isActive: false }).where(eq(productVariants.id, old.id)) }
  }
  for (const [i, { id, ...v }] of variants.entries()) {
    if (!id) { await tx.insert(productVariants).values({ ...v, productId, sortOrder: i }); continue }
    if (existing.find((e) => e.id === id)!.stockUnit !== v.stockUnit && (await tx.$count(inventory, eq(inventory.variantId, id)))) {
      throw conflict(`${v.name}: the stock unit cannot change once stock has been recorded`)
    }
    await tx.update(productVariants).set({ ...v, sortOrder: i }).where(eq(productVariants.id, id))
  }
}
/** Soft delete: orders and stock history keep pointing at the product. */
export async function removeProduct(id: string) {
  const [row] = await db.update(products).set({ deletedAt: new Date(), status: 'archived', slug: sql`${products.slug} || '-deleted-' || left(${products.id}::text, 8)` })
    .where(and(eq(products.id, id), sql`deleted_at is null`)).returning({ name: products.name })
  if (!row) throw notFound('Product')
  return row
}
export async function setCollectionProducts(collectionId: string, productIds: string[]) {
  const { collectionProducts } = schema
  await db.transaction(async (tx) => {
    await tx.delete(collectionProducts).where(and(eq(collectionProducts.collectionId, collectionId), productIds.length ? notInArray(collectionProducts.productId, productIds) : undefined))
    if (productIds.length) await tx.insert(collectionProducts).values(productIds.map((productId, i) => ({ collectionId, productId, sortOrder: i }))).onConflictDoUpdate({ target: [collectionProducts.collectionId, collectionProducts.productId], set: { sortOrder: sql`excluded.sort_order` } })
  })
}
