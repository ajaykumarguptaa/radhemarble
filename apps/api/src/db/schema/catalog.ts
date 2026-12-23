import { date, type AnyPgColumn, boolean, check, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { PRICE_UNITS, STOCK_UNITS } from '@showroom/shared'
import { createdAt, id, money, percent, qty, ts, updatedAt } from './_helpers.ts'
import { users } from './auth.ts'

export const priceUnit = pgEnum('price_unit', PRICE_UNITS)
export const stockUnit = pgEnum('stock_unit', STOCK_UNITS)

export const mediaAssets = pgTable('media_assets', {
  id: id(),
  /** 'external' only exists for demo seed images until they are imported to Cloudinary. */
  provider: text({ enum: ['cloudinary', 'external'] }).notNull().default('cloudinary'),
  publicId: text().notNull().unique(), secureUrl: text().notNull(), folder: text().notNull().default('showroom'),
  format: text(), width: integer(), height: integer(), bytes: integer(), resourceType: text().notNull().default('image'),
  altText: text().notNull().default(''), uploadedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.folder), index().on(t.createdAt)])

export const categories = pgTable('categories', {
  id: id(), parentId: uuid().references((): AnyPgColumn => categories.id, { onDelete: 'restrict' }),
  name: text().notNull(), slug: text().notNull().unique(), description: text().notNull().default(''),
  imageId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }),
  /** Specification names suggested when adding products to this category. */
  specTemplate: jsonb().$type<string[]>().notNull().default([]),
  sortOrder: integer().notNull().default(0), isActive: boolean().notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.parentId)])

export const brands = pgTable('brands', {
  id: id(), name: text().notNull(), slug: text().notNull().unique(), description: text().notNull().default(''),
  logoId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }),
  isFeatured: boolean().notNull().default(false), isActive: boolean().notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
})

export const products = pgTable('products', {
  id: id(), name: text().notNull(), slug: text().notNull().unique(), sku: text().notNull().unique(),
  categoryId: uuid().notNull().references(() => categories.id, { onDelete: 'restrict' }),
  brandId: uuid().references(() => brands.id, { onDelete: 'restrict' }),
  shortDescription: text().notNull().default(''), description: text().notNull().default(''),
  material: text(), colour: text(), finish: text(),
  taxRate: percent().notNull().default(18), hsnCode: text(),
  /** Slab-tracked products are sold as individually numbered slabs. */
  tracksSlabs: boolean().notNull().default(false),
  isFeatured: boolean().notNull().default(false), isNewArrival: boolean().notNull().default(false),
  status: text({ enum: ['draft', 'active', 'archived'] }).notNull().default('draft'),
  seoTitle: text(), seoDescription: text(), deletedAt: ts(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [
  index().on(t.categoryId), index().on(t.brandId), index().on(t.status, t.createdAt),
  index('products_search_idx').using('gin', sql`to_tsvector('simple', ${t.name} || ' ' || ${t.sku} || ' ' || coalesce(${t.material}, '') || ' ' || coalesce(${t.colour}, '') || ' ' || coalesce(${t.finish}, ''))`),
  check('products_tax_ck', sql`${t.taxRate} between 0 and 100`),
])

export const productVariants = pgTable('product_variants', {
  id: id(), productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }),
  sku: text().notNull().unique(), name: text().notNull(),
  size: text(), colour: text(), finish: text(), thickness: text(), design: text(), packaging: text(),
  lengthMm: qty(), widthMm: qty(), weightKg: qty(),
  price: money(), priceUnit: priceUnit().notNull(), discountPercent: percent().notNull().default(0),
  stockUnit: stockUnit().notNull(), piecesPerUnit: integer(), coverageSqft: qty(),
  minStock: qty().notNull().default(0), isActive: boolean().notNull().default(true), sortOrder: integer().notNull().default(0),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [
  index().on(t.productId),
  check('variants_price_ck', sql`${t.priceUnit} = 'quote' or ${t.price} >= 0`),
  check('variants_discount_ck', sql`${t.discountPercent} between 0 and 100`),
])

export const productSpecifications = pgTable('product_specifications', {
  id: id(), productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }),
  name: text().notNull(), value: text().notNull(), sortOrder: integer().notNull().default(0),
}, (t) => [index().on(t.productId)])

export const productImages = pgTable('product_images', {
  id: id(), productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }),
  assetId: uuid().notNull().references(() => mediaAssets.id, { onDelete: 'restrict' }), sortOrder: integer().notNull().default(0),
}, (t) => [unique().on(t.productId, t.assetId), index().on(t.assetId)])

export const collections = pgTable('collections', {
  id: id(), name: text().notNull(), slug: text().notNull().unique(), description: text().notNull().default(''),
  imageId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }),
  isFeatured: boolean().notNull().default(false), isActive: boolean().notNull().default(true), sortOrder: integer().notNull().default(0),
  createdAt: createdAt(), updatedAt: updatedAt(),
})
export const collectionProducts = pgTable('collection_products', {
  collectionId: uuid().notNull().references(() => collections.id, { onDelete: 'cascade' }),
  productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }), sortOrder: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.collectionId, t.productId] }), index().on(t.productId)])

export const banners = pgTable('banners', {
  id: id(), placement: text({ enum: ['hero', 'gallery', 'promo'] }).notNull().default('hero'),
  eyebrow: text().notNull().default(''), title: text().notNull(), subtitle: text().notNull().default(''),
  ctaLabel: text().notNull().default(''), ctaHref: text().notNull().default(''),
  imageId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }),
  isActive: boolean().notNull().default(true), sortOrder: integer().notNull().default(0), createdAt: createdAt(), updatedAt: updatedAt(),
})

export const reviews = pgTable('reviews', {
  id: id(), productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }),
  userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
  rating: integer().notNull(), title: text().notNull().default(''), body: text().notNull(),
  isVerifiedPurchase: boolean().notNull().default(false), isFeatured: boolean().notNull().default(false),
  status: text({ enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [unique().on(t.productId, t.userId), index().on(t.status), check('reviews_rating_ck', sql`${t.rating} between 1 and 5`)])

export const wishlists = pgTable('wishlists', { id: id(), userId: uuid().notNull().unique().references(() => users.id, { onDelete: 'cascade' }), createdAt: createdAt() })
export const wishlistItems = pgTable('wishlist_items', {
  wishlistId: uuid().notNull().references(() => wishlists.id, { onDelete: 'cascade' }),
  productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }), createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.wishlistId, t.productId] })])

export const businessSettings = pgTable('business_settings', { key: text().primaryKey(), value: jsonb().notNull(), updatedAt: updatedAt() })
export const newsletterSubscribers = pgTable('newsletter_subscribers', { id: id(), email: text().notNull(), createdAt: createdAt() }, (t) => [uniqueIndex('newsletter_email_uq').on(sql`lower(${t.email})`)])
export const contactEnquiries = pgTable('contact_enquiries', {
  id: id(), name: text().notNull(), phone: text().notNull(), email: text(), message: text().notNull(),
  isHandled: boolean().notNull().default(false), note: text().notNull().default(''), createdAt: createdAt(),
}, (t) => [index().on(t.createdAt)])

/** Daily totals only: nothing here identifies a visitor. */
export const productViews = pgTable('product_views', {
  productId: uuid().notNull().references(() => products.id, { onDelete: 'cascade' }), day: date().notNull(), views: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.productId] }), index().on(t.productId)])
export const searchTerms = pgTable('search_terms', {
  day: date().notNull(), term: text().notNull(), searches: integer().notNull().default(0), results: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.term] })])
