import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Permission } from '@showroom/shared'
import { db, schema } from '../../db/client.ts'
import { badRequest, notFound } from '../../utils/errors.ts'
import { like } from '../../utils/misc.ts'
import { findProduct } from '../catalog/catalog.repository.ts'
import { productInput, saveProduct } from '../catalog/catalog.service.ts'
const { products, productVariants, inventorySlabs, categories } = schema

const ids = z.array(z.uuid()).min(1, 'Choose at least one product').max(200, 'Change up to 200 products at a time').transform((x) => [...new Set(x)])
export const bulkInput = z.discriminatedUnion('action', [
  z.object({ ids, action: z.literal('status'), value: z.enum(['draft', 'active', 'archived']) }),
  z.object({ ids, action: z.literal('category'), value: z.uuid('Choose a category') }),
  z.object({ ids, action: z.literal('featured'), value: z.boolean() }),
  z.object({ ids, action: z.literal('new'), value: z.boolean() }),
  z.object({ ids, action: z.literal('price'), value: z.number().min(-90, 'Lower prices by at most 90%').max(500, 'Raise prices by at most 500%').refine((n) => n !== 0, 'Enter a percentage') }),
  z.object({ ids, action: z.literal('discount'), value: z.number().min(0).max(100) }),
])
export async function bulkEdit(i: z.infer<typeof bulkInput>) {
  return db.transaction(async (tx) => {
    const found = (await tx.select({ id: products.id }).from(products).where(and(inArray(products.id, i.ids), isNull(products.deletedAt))).for('update')).map((x) => x.id)
    if (found.length !== i.ids.length) throw badRequest('Some of these products no longer exist. Reload and try again.')
    const set = (v: Partial<typeof products.$inferInsert>) => tx.update(products).set(v).where(inArray(products.id, found)), mine = inArray(productVariants.productId, found)
    // Old prices go into the audit log, so a mistake can be traced and put right.
    let before: unknown
    switch (i.action) {
      case 'status': await set({ status: i.value }); break
      case 'featured': await set({ isFeatured: i.value }); break
      case 'new': await set({ isNewArrival: i.value }); break
      case 'category': if (!(await tx.$count(categories, eq(categories.id, i.value)))) throw notFound('Category'); await set({ categoryId: i.value }); break
      case 'discount': before = await tx.select({ sku: productVariants.sku, discount: productVariants.discountPercent }).from(productVariants).where(mine); await tx.update(productVariants).set({ discountPercent: i.value }).where(mine); break
      case 'price': {
        const factor = sql`(1 + ${i.value}::numeric / 100)`, slabs = and(eq(inventorySlabs.status, 'available'), inArray(inventorySlabs.variantId, tx.select({ id: productVariants.id }).from(productVariants).where(mine)))
        before = { variants: await tx.select({ sku: productVariants.sku, price: productVariants.price }).from(productVariants).where(mine), slabs: await tx.select({ slab: inventorySlabs.slabNumber, price: inventorySlabs.sellingPrice }).from(inventorySlabs).where(slabs) }
        await tx.update(productVariants).set({ price: sql`round(${productVariants.price} * ${factor}, 2)` }).where(and(mine, sql`${productVariants.price} is not null`))
        await tx.update(inventorySlabs).set({ sellingPrice: sql`round(${inventorySlabs.sellingPrice} * ${factor}, 2)` }).where(slabs)
      }
    }
    return { changed: found.length, before }
  })
}
/** The copy starts as a hidden draft with its own SKUs and no stock. */
export async function duplicateProduct(id: string) {
  const p = await findProduct({ id }, true)
  if (!p) throw notFound('Product')
  const { rows } = await db.execute<{ sku: string }>(sql`select sku from products union select sku from product_variants`), taken = new Set(rows.map((r) => r.sku.toLowerCase()))
  const fresh = (sku: string) => { for (let n = 1; ; n++) { const s = `${sku.slice(0, 50)}-COPY${n > 1 ? n : ''}`; if (!taken.has(s.toLowerCase())) { taken.add(s.toLowerCase()); return s } } }
  const sku = fresh(p.sku), input = productInput.parse({ ...p, name: `${p.name.slice(0, 190)} (copy)`, slug: `${p.slug.slice(0, 150)}-${sku}`, sku, status: 'draft', isFeatured: false, imageIds: p.images.map((i) => i.id), variants: p.variants.filter((v) => v.isActive).map(({ id: _, ...v }) => ({ ...v, sku: fresh(v.sku) })) })
  return { id: await saveProduct(input), name: input.name }
}
export async function exportProducts() {
  return (await db.execute(sql`select p.name as "Product", v.name as "Variant", v.sku as "SKU", c.name as "Category", coalesce(b.name, '') as "Brand", p.status as "Status", v.price_unit as "Priced per", coalesce(v.price::text, '') as "Price", v.discount_percent::float8 as "Discount %", v.min_stock::float8 as "Reorder at",
    coalesce((select sum(i.on_hand - i.reserved) from inventory i where i.variant_id = v.id), 0)::float8 as "Available"
    from product_variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id left join brands b on b.id = p.brand_id where p.deleted_at is null and v.is_active order by p.name, v.sort_order`)).rows
}
const cell = z.string().trim().max(200).default('')
export const importInput = z.object({ apply: z.boolean().default(false), rows: z.array(z.object({ sku: cell, price: cell, discount: cell, minStock: cell })).min(1, 'The file has no rows').max(2000, 'Import up to 2,000 rows at a time') })
type Change = { sku: string; name: string; field: 'Price' | 'Discount %' | 'Reorder at'; from: string; to: string }
/** Updates prices, discounts and reorder levels by SKU. Empty cells are left alone. Without `apply`, nothing is written. */
export async function importPrices({ rows, apply }: z.infer<typeof importInput>) {
  return db.transaction(async (tx) => {
    const list = await tx.select({ v: productVariants, name: products.name }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(and(isNull(products.deletedAt), inArray(sql`lower(${productVariants.sku})`, rows.map((r) => r.sku.toLowerCase())))).for('update', { of: productVariants })
    const bySku = new Map(list.map((x) => [x.v.sku.toLowerCase(), x])), seen = new Set<string>(), changes: Change[] = [], errors: { row: number; sku: string; message: string }[] = []
    for (const [n, r] of rows.entries()) {
      const key = r.sku.toLowerCase(), hit = bySku.get(key), bad = (message: string) => errors.push({ row: n + 2, sku: r.sku, message })
      if (!key) { bad('No SKU'); continue } if (!hit) { bad('No product has this SKU'); continue } if (seen.has(key)) { bad('This SKU appears twice'); continue }
      seen.add(key)
      const num = (s: string, label: string, max: number) => { const x = Number(s.replace(/[₹,%\s]/g, '')); if (!Number.isFinite(x) || x < 0 || x > max || !/\d/.test(s)) { bad(`${label} "${s}" is not valid`); return undefined } return x }
      const { v, name } = hit, set: Partial<typeof productVariants.$inferInsert> = {}, note = (field: Change['field'], from: unknown, to: unknown) => changes.push({ sku: v.sku, name: `${name}, ${v.name}`, field, from: String(from ?? ''), to: String(to) })
      if (r.price) { const x = num(r.price, 'Price', 999_999_999); if (x !== undefined) { if (v.priceUnit === 'quote') bad('This product is priced on request'); else if (x.toFixed(2) !== v.price) { set.price = x.toFixed(2); note('Price', v.price, set.price) } } }
      if (r.discount) { const x = num(r.discount, 'Discount', 100); if (x !== undefined && Math.round(x * 100) / 100 !== v.discountPercent) { set.discountPercent = Math.round(x * 100) / 100; note('Discount %', v.discountPercent, set.discountPercent) } }
      if (r.minStock) { const x = num(r.minStock, 'Reorder level', 10_000_000); if (x !== undefined && Math.round(x * 1000) / 1000 !== v.minStock) { set.minStock = Math.round(x * 1000) / 1000; note('Reorder at', v.minStock, set.minStock) } }
      if (apply && Object.keys(set).length) await tx.update(productVariants).set(set).where(eq(productVariants.id, v.id))
    }
    return { applied: apply, changes, errors }
  })
}
export type Found = { kind: string; label: string; detail: string; to: string }
/** One search box over everything this person is allowed to see. */
export async function quickFind(q: string, perms: Permission[]) {
  const t = like(q), has = (p: Permission) => perms.includes(p), url = (path: string, col: string) => sql`${path + '?q='} || replace(replace(replace(${sql.raw(col)}, '%', '%25'), '&', '%26'), '#', '%23')`
  const parts = [
    has('catalog.view') && sql`(select 'Product' as kind, p.name as label, p.sku as detail, '/admin/products/' || p.id as "to" from products p join categories c on c.id = p.category_id left join brands b on b.id = p.brand_id where p.deleted_at is null and (concat_ws(' ', p.name, p.sku, p.material, p.colour, c.name, b.name) ilike ${t} or exists (select 1 from product_variants v where v.product_id = p.id and v.sku ilike ${t})) order by p.name ilike ${t} desc, p.name limit 6)`,
    has('inventory.view') && sql`(select 'Slab', s.slab_number, p.name || ', ' || s.status, ${url('/admin/slabs', 's.slab_number')} from inventory_slabs s join product_variants v on v.id = s.variant_id join products p on p.id = v.product_id where s.slab_number ilike ${t} order by s.slab_number limit 5)`,
    has('purchases.view') && sql`(select 'Supplier', business_name, coalesce(phone, ''), ${url('/admin/suppliers', 'business_name')} from suppliers where business_name ilike ${t} or contact_person ilike ${t} or phone ilike ${t} order by business_name limit 4)`,
    has('purchases.view') && sql`(select 'Purchase', o.number, s.business_name, '/admin/purchases/' || o.id from purchase_orders o join suppliers s on s.id = o.supplier_id where o.number ilike ${t} order by o.created_at desc limit 4)`,
    has('orders.view') && sql`(select 'Sale', number, customer_name || coalesce(', ' || customer_phone, ''), '/admin/sales/' || id from sales where concat_ws(' ', number, customer_name, customer_phone) ilike ${t} order by created_at desc limit 5)`,
    has('orders.view') && sql`(select 'Bakaya', name, coalesce(phone, ''), '/admin/dues/' || id from customer_accounts where concat_ws(' ', name, phone, phone_key) ilike ${t} order by updated_at desc limit 5)`,
    has('customers.view') && sql`(select 'Mistri', name, phone || coalesce(', ' || area, ''), ${url('/admin/mistris', 'phone')} from mistris where concat_ws(' ', name, phone, phone_key, area) ilike ${t} order by name limit 4)`,
    has('customers.view') && sql`(select 'Enquiry', name, left(message, 80), ${url('/admin/enquiries', 'name')} from contact_enquiries where name ilike ${t} or phone ilike ${t} or message ilike ${t} order by created_at desc limit 4)`,
  ].filter((x) => x !== false)
  return parts.length ? (await db.execute<Found>(sql.join(parts, sql` union all `))).rows : []
}
