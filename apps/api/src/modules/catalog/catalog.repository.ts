import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import type { PriceUnit, StockUnit } from '@showroom/shared'
import { db, schema, type Executor } from '../../db/client.ts'

export type ImageRef = { url: string; alt: string; width: number | null; height: number | null }
export type ProductCard = {
  id: string; name: string; slug: string; status: string; sku: string; shortDescription: string; brand: string | null; category: string; categorySlug: string
  image: ImageRef | null; tracksSlabs: boolean; isNewArrival: boolean; isFeatured: boolean; variantCount: number; available: number; minStock?: number
  variantId: string | null; price: string | null; priceUnit: PriceUnit | null; discountPercent: number; stockUnit: StockUnit | null
}
export const imageJson = (alias: string) => sql.raw(`case when ${alias}.id is null then null else json_build_object('url', ${alias}.secure_url, 'alt', ${alias}.alt_text, 'width', ${alias}.width, 'height', ${alias}.height) end`)
/** Sellable stock of a variant, across active warehouses. */
export const availableSql = (variantRef: string) => sql.raw(`(select coalesce(sum(i.on_hand - i.reserved), 0) from inventory i join warehouses w on w.id = i.warehouse_id and w.is_active where i.variant_id = ${variantRef})::float8`)

export type ProductFilters = {
  page: number; pageSize: number; q?: string; category?: string; brand?: string[]; collection?: string; finish?: string[]; colour?: string[]; material?: string[]
  minPrice?: number; maxPrice?: number; inStock?: boolean; featured?: boolean; isNew?: boolean; ids?: string[]
  /** Staff filter for incomplete records. */
  gap?: 'photo' | 'description'
  status?: 'draft' | 'active' | 'archived' | 'any'; sort?: 'newest' | 'price_asc' | 'price_desc' | 'name' | 'popular'
}
const inList = (col: string, v?: string[]) => (v?.length ? sql`lower(${sql.raw(col)}) in (${sql.join(v.map((x) => sql`${x.toLowerCase()}`), sql`, `)})` : undefined)
const escapeLike = (w: string) => `%${w.replace(/[\\%_]/g, '\\$&')}%`

/** Common Hindi words for what the shop sells, so a search typed in Hindi finds it. */
const HINDI: Record<string, string> = { 'टाइल': 'tile', 'टाइल्स': 'tile', 'टाईल': 'tile', 'टाईल्स': 'tile', 'मार्बल': 'marble', 'संगमरमर': 'marble', 'ग्रेनाइट': 'granite', 'ग्रेनाईट': 'granite', 'पत्थर': 'stone', 'बेसिन': 'basin', 'नल': 'faucet', 'शावर': 'shower', 'सफेद': 'white', 'सफ़ेद': 'white', 'काला': 'black', 'हरा': 'green', 'बाथरूम': 'bathroom', 'किचन': 'kitchen', 'रसोई': 'kitchen', 'फर्श': 'floor', 'दीवार': 'wall' }

function conditions(f: ProductFilters): SQL {
  const parts: (SQL | undefined)[] = [
    sql`p.deleted_at is null`,
    f.status === 'any' ? undefined : sql`p.status = ${f.status ?? 'active'}`,
    f.status === undefined ? sql`c.is_active` : undefined,
    f.category ? sql`p.category_id in (with recursive tree as (select id from categories where slug = ${f.category} union select k.id from categories k join tree t on k.parent_id = t.id) select id from tree)` : undefined,
    f.collection ? sql`exists (select 1 from collection_products cp join collections col on col.id = cp.collection_id where cp.product_id = p.id and col.slug = ${f.collection})` : undefined,
    inList('b.slug', f.brand), inList('p.finish', f.finish), inList('p.colour', f.colour), inList('p.material', f.material),
    f.minPrice !== undefined ? sql`v.net >= ${f.minPrice}` : undefined, f.maxPrice !== undefined ? sql`v.net <= ${f.maxPrice}` : undefined,
    f.gap === 'photo' ? sql`m.id is null` : f.gap === 'description' ? sql`p.description = '' and p.short_description = ''` : undefined,
    f.inStock ? sql`s.available > 0` : undefined, f.featured ? sql`p.is_featured` : undefined, f.isNew ? sql`p.is_new_arrival` : undefined,
    f.ids ? (f.ids.length ? sql`p.id in (${sql.join(f.ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql`false`) : undefined,
    // Every word must match somewhere, in any order: "white marble polished".
    ...(f.q ?? '').split(/\s+/).filter(Boolean).slice(0, 8).map((w) => sql`concat_ws(' ', p.name, p.sku, p.material, p.colour, p.finish, p.short_description, b.name, c.name, (select name from categories where id = c.parent_id)) ilike ${escapeLike(HINDI[w.normalize('NFC')] ?? w)}`),
  ]
  return sql.join(parts.filter((x): x is SQL => Boolean(x)), sql` and `)
}
const from = sql`
  from products p join categories c on c.id = p.category_id left join brands b on b.id = p.brand_id
  left join lateral (
    select x.id, x.price, x.price_unit, x.discount_percent, x.stock_unit, x.price * (1 - x.discount_percent / 100) as net
    from product_variants x where x.product_id = p.id and x.is_active order by (x.price is null), x.price * (1 - x.discount_percent / 100), x.sort_order limit 1) v on true
  left join lateral (
    select count(*)::int as variant_count, coalesce(sum(x.min_stock), 0)::float8 as min_stock,
      coalesce(sum((select sum(i.on_hand - i.reserved) from inventory i join warehouses w on w.id = i.warehouse_id and w.is_active where i.variant_id = x.id)), 0)::float8 as available
    from product_variants x where x.product_id = p.id and x.is_active) s on true
  left join lateral (select m.* from product_images pi join media_assets m on m.id = pi.asset_id where pi.product_id = p.id order by pi.sort_order limit 1) m on true`

const ORDER = {
  newest: sql`p.created_at desc, p.id`, name: sql`p.name, p.id`, price_asc: sql`v.net asc nulls last, p.id`, price_desc: sql`v.net desc nulls last, p.id`,
  popular: sql`(select coalesce(sum(oi.quantity), 0) from order_items oi join product_variants pv on pv.id = oi.variant_id join orders o on o.id = oi.order_id and o.status <> 'cancelled' where pv.product_id = p.id) desc, p.is_featured desc, p.created_at desc, p.id`,
}
export async function findProducts(f: ProductFilters) {
  const where = conditions(f)
  const [items, count] = await Promise.all([
    db.execute<ProductCard>(sql`select p.id, p.name, p.slug, p.status, p.sku, p.short_description as "shortDescription", b.name as brand, c.name as category, c.slug as "categorySlug",
      ${imageJson('m')} as image, p.tracks_slabs as "tracksSlabs", p.is_new_arrival as "isNewArrival", p.is_featured as "isFeatured", s.variant_count as "variantCount", s.available, s.min_stock as "minStock",
      v.id as "variantId", v.price, v.price_unit as "priceUnit", coalesce(v.discount_percent, 0)::float8 as "discountPercent", v.stock_unit as "stockUnit"
      ${from} where ${where} order by ${ORDER[f.sort ?? 'newest']} limit ${f.pageSize} offset ${(f.page - 1) * f.pageSize}`),
    db.execute<{ n: number }>(sql`select count(*)::int as n ${from} where ${where}`),
  ])
  // Storefront callers never pass a status; reorder levels are for staff only.
  const rows = f.status ? items.rows : items.rows.map(({ minStock: _, ...card }) => card)
  return { items: rows as ProductCard[], total: count.rows[0]!.n }
}
/** Counts within the page being filtered: its category, collection or search. */
export async function findFacets(f: Pick<ProductFilters, 'category' | 'collection' | 'q' | 'featured' | 'isNew'>) {
  const where = conditions({ page: 1, pageSize: 1, ...f })
  const { rows } = await db.execute<{ facet: string; value: string; label: string; count: number }>(sql`
    with base as (select p.finish, p.colour, p.material, b.slug as brand_slug, b.name as brand_name ${from} where ${where})
    select 'brand' as facet, brand_slug as value, brand_name as label, count(*)::int as count from base where brand_slug is not null group by 2, 3
    union all select 'finish', finish, finish, count(*)::int from base where finish is not null group by 2
    union all select 'colour', colour, colour, count(*)::int from base where colour is not null group by 2
    union all select 'material', material, material, count(*)::int from base where material is not null group by 2 order by 1, 3`)
  return rows
}
export async function findProduct(by: { slug?: string; id?: string }, admin = false, ex: Executor = db) {
  const { products, categories, brands, productVariants, productSpecifications, productImages, mediaAssets } = schema
  const [row] = await ex.select({ product: products, category: { id: categories.id, name: categories.name, slug: categories.slug }, brand: { id: brands.id, name: brands.name, slug: brands.slug } })
    .from(products).innerJoin(categories, eq(categories.id, products.categoryId)).leftJoin(brands, eq(brands.id, products.brandId))
    .where(and(isNull(products.deletedAt), by.slug ? eq(products.slug, by.slug) : eq(products.id, by.id!), admin ? undefined : and(eq(products.status, 'active'), eq(categories.isActive, true))))
  if (!row) return null
  const pid = row.product.id
  const [variants, specs, images] = await Promise.all([
    ex.select().from(productVariants).where(and(eq(productVariants.productId, pid), admin ? undefined : eq(productVariants.isActive, true))).orderBy(asc(productVariants.sortOrder), asc(productVariants.createdAt)),
    ex.select({ name: productSpecifications.name, value: productSpecifications.value }).from(productSpecifications).where(eq(productSpecifications.productId, pid)).orderBy(asc(productSpecifications.sortOrder)),
    ex.select({ id: mediaAssets.id, url: mediaAssets.secureUrl, alt: mediaAssets.altText, width: mediaAssets.width, height: mediaAssets.height })
      .from(productImages).innerJoin(mediaAssets, eq(mediaAssets.id, productImages.assetId)).where(eq(productImages.productId, pid)).orderBy(asc(productImages.sortOrder)),
  ])
  const stock = await availability(variants.map((v) => v.id), ex)
  return { ...row.product, category: row.category, brand: row.brand?.id ? row.brand : null, variants: variants.map((v) => ({ ...v, available: stock.get(v.id) ?? 0 })), specifications: specs, images }
}
export async function availability(ids: string[], ex: Executor = db) {
  if (!ids.length) return new Map<string, number>()
  const { inventory, warehouses } = schema
  const rows = await ex.select({ id: inventory.variantId, n: sql<number>`sum(${inventory.onHand} - ${inventory.reserved})::float8` }).from(inventory)
    .innerJoin(warehouses, and(eq(warehouses.id, inventory.warehouseId), eq(warehouses.isActive, true))).where(inArray(inventory.variantId, ids)).groupBy(inventory.variantId)
  return new Map(rows.map((r) => [r.id, r.n]))
}
