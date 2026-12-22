/** Stock maintenance on top of the ledger: categories at a glance, new items with opening stock, and physical counts. */
import { and, asc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { PRICE_UNITS, STOCK_UNITS } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, moneyInput, nextNumber, paged, slugify, type PageQuery } from '../../utils/misc.ts'
import { productInput, saveProduct } from '../catalog/catalog.service.ts'
import { trackedVariant, whole } from './inventory.service.ts'
import { applyMovement, setRack } from './ledger.ts'

const { inventory, products, productVariants, stockAdjustments, stockCounts, stockCountItems, warehouses } = schema

/** Totals include the categories inside. */
export const categoryStock = async () => (await db.execute(sql`with recursive tree as (select id as root, id from categories union all select t.root, c.id from tree t join categories c on c.parent_id = t.id),
    v as (select v.id, p.id as product, p.category_id, v.min_stock, coalesce(sum(i.on_hand - i.reserved), 0) as free, coalesce(sum(i.on_hand * i.avg_cost), 0) as value from product_variants v join products p on p.id = v.product_id left join inventory i on i.variant_id = v.id where p.deleted_at is null and p.status <> 'archived' and v.is_active group by v.id, p.id)
  select c.id, c.name, c.description, c.parent_id as "parentId", c.image_id as "imageId", c.is_active as "isActive", m.secure_url as image, s.* from categories c left join media_assets m on m.id = c.image_id
    cross join lateral (select count(distinct v.product)::int as products, count(v.id)::int as items, count(*) filter (where v.free <= 0)::int as out, count(*) filter (where v.free > 0 and v.free <= v.min_stock)::int as low, coalesce(sum(v.value), 0)::numeric(16,2) as value from tree t join v on v.category_id = t.id where t.root = c.id) s
  order by c.sort_order, c.name`)).rows

export const itemInput = z.object({
  name: z.string().trim().min(2).max(200), sku: z.string().trim().max(60).default(''), categoryId: z.uuid(), brandId: z.uuid().nullish(), variantName: z.string().trim().max(160).default(''),
  stockUnit: z.enum(STOCK_UNITS).exclude(['slab']), priceUnit: z.enum(PRICE_UNITS), price: z.union([z.literal('').transform(() => null), moneyInput]).nullish(), coverageSqft: z.union([z.literal('').transform(() => null), z.coerce.number().positive().max(1_000_000)]).nullish(),
  taxRate: z.coerce.number().min(0).max(100).default(18), minStock: z.coerce.number().min(0).max(10_000_000).default(0), description: z.string().trim().max(400).default(''), imageIds: z.array(z.uuid()).max(20).default([]), publish: z.boolean().default(false),
  opening: z.array(z.object({ warehouseId: z.uuid(), quantity: z.coerce.number().positive().max(10_000_000), unitCost: z.union([z.literal('').transform(() => null), moneyInput]).nullish(), rackLocation: z.string().trim().max(80).nullish() })).max(50).default([]),
}).refine((i) => new Set(i.opening.map((o) => o.warehouseId)).size === i.opening.length, { path: ['opening'], message: 'List each godown once' })
/** Product, photos and opening stock are saved together or not at all. */
export async function createItem(i: z.infer<typeof itemInput>, actorId: string) {
  return db.transaction(async (tx) => {
    const sku = i.sku || (await nextNumber(tx, (slugify(i.name).replace(/[^a-z]/g, '').slice(0, 3) || 'itm').toUpperCase())), taken = await tx.$count(products, eq(products.slug, slugify(i.name)))
    const input = productInput.parse({ name: i.name, slug: taken ? `${i.name}-${sku}` : undefined, sku, categoryId: i.categoryId, brandId: i.brandId, shortDescription: i.description, taxRate: i.taxRate, status: i.publish ? 'active' : 'draft', imageIds: i.imageIds,
      variants: [{ sku, name: i.variantName || 'Standard', price: i.priceUnit === 'quote' ? null : i.price, priceUnit: i.priceUnit, stockUnit: i.stockUnit, coverageSqft: i.coverageSqft, minStock: i.minStock }] })
    const id = await saveProduct(input, undefined, tx), [v] = await tx.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.productId, id))
    for (const o of i.opening) {
      whole(i.stockUnit, o.quantity)
      await applyMovement(tx, { variantId: v!.id, warehouseId: o.warehouseId, type: 'stock_in', onHand: o.quantity, unitCost: o.unitCost, note: 'Opening stock', actorId })
      if (o.rackLocation) await setRack(tx, v!.id, o.warehouseId, o.rackLocation)
    }
    return { id, variantId: v!.id, sku }
  })
}
export async function updateStockSettings(variantId: string, i: { minStock: number; racks: { warehouseId: string; rackLocation: string | null }[] }) {
  await db.transaction(async (tx) => {
    const [v] = await tx.update(productVariants).set({ minStock: i.minStock }).where(eq(productVariants.id, variantId)).returning()
    if (!v) throw notFound('Product')
    for (const r of i.racks) await setRack(tx, variantId, r.warehouseId, r.rackLocation)
  })
}

/** Slabs are numbered and checked one by one, so a count covers everything else. */
export async function openCount(i: { warehouseId: string; categoryId?: string | null; note?: string | null }, actorId: string) {
  return db.transaction(async (tx) => {
    const [w] = await tx.select().from(warehouses).where(eq(warehouses.id, i.warehouseId)).for('update')
    if (!w) throw notFound('Godown')
    const [busy] = await tx.select().from(stockCounts).where(and(eq(stockCounts.warehouseId, i.warehouseId), eq(stockCounts.status, 'open')))
    if (busy) throw conflict(`${busy.number} is still open for ${w.name}. Finish or cancel it first.`)
    const [c] = await tx.insert(stockCounts).values({ ...i, number: await nextNumber(tx, 'SC'), createdBy: actorId }).returning()
    const n = await tx.execute(sql`insert into stock_count_items (id, count_id, variant_id, system_qty) select gen_random_uuid(), ${c!.id}, i.variant_id, i.on_hand from inventory i join product_variants v on v.id = i.variant_id join products p on p.id = v.product_id
      where i.warehouse_id = ${i.warehouseId} and not p.tracks_slabs and (i.on_hand > 0 or (p.deleted_at is null and p.status <> 'archived' and v.is_active)) ${i.categoryId ? sql`and p.category_id in (with recursive t as (select id from categories where id = ${i.categoryId} union select c.id from categories c join t on c.parent_id = t.id) select id from t)` : sql``}`)
    if (!n.rowCount) throw badRequest('Nothing to count here. Stock has not been recorded yet, or it is all numbered slabs.')
    return c!
  })
}
const tally = sql`count(x.id)::int as items, count(x.counted_qty)::int as counted, count(*) filter (where x.counted_qty <> x.system_qty)::int as different`
export async function listCounts(q: PageQuery & { warehouseId?: string; status?: string }) {
  const where = sql`where true ${q.warehouseId ? sql`and c.warehouse_id = ${q.warehouseId}` : sql``} ${q.status ? sql`and c.status = ${q.status}` : sql``} ${q.q ? sql`and (c.number ilike ${like(q.q)} or c.note ilike ${like(q.q)})` : sql``}`
  const [items, n] = await Promise.all([
    db.execute(sql`select c.id, c.number, c.status, c.note, c.created_at as "createdAt", c.closed_at as "closedAt", w.name as warehouse, g.name as category, u.name as actor, ${tally} from stock_counts c join warehouses w on w.id = c.warehouse_id left join categories g on g.id = c.category_id left join users u on u.id = c.created_by left join stock_count_items x on x.count_id = c.id ${where} group by c.id, w.id, g.id, u.id order by c.created_at desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from stock_counts c ${where}`)])
  return paged(items.rows, n.rows[0]!.n, q)
}
export async function getCount(id: string) {
  const [head, items] = await Promise.all([
    db.execute(sql`select c.id, c.number, c.status, c.note, c.warehouse_id as "warehouseId", c.created_at as "createdAt", c.closed_at as "closedAt", w.name as warehouse, g.name as category, u.name as actor, z.name as "closedBy" from stock_counts c join warehouses w on w.id = c.warehouse_id left join categories g on g.id = c.category_id left join users u on u.id = c.created_by left join users z on z.id = c.closed_by where c.id = ${id}`),
    db.execute(sql`select x.variant_id as "variantId", p.name as "productName", v.name as "variantName", v.sku, v.stock_unit as "stockUnit", g.name as category, i.rack_location as rack, x.system_qty::float8 as "systemQty", x.counted_qty::float8 as "countedQty", coalesce(i.avg_cost, 0)::float8 as "avgCost", u.name as "countedBy",
        (select m.secure_url from product_images pi join media_assets m on m.id = pi.asset_id where pi.product_id = p.id order by pi.sort_order limit 1) as image
      from stock_count_items x join stock_counts c on c.id = x.count_id join product_variants v on v.id = x.variant_id join products p on p.id = v.product_id join categories g on g.id = p.category_id left join inventory i on i.variant_id = x.variant_id and i.warehouse_id = c.warehouse_id left join users u on u.id = x.counted_by
      where x.count_id = ${id} order by i.rack_location nulls last, p.name, v.sku`)])
  if (!head.rows[0]) throw notFound('Stock count')
  return { ...head.rows[0], items: items.rows }
}
async function lockOpen(tx: Tx, id: string) {
  const [c] = await tx.select().from(stockCounts).where(eq(stockCounts.id, id)).for('update')
  if (!c) throw notFound('Stock count')
  if (c.status !== 'open') throw conflict('This count is already closed')
  return c
}
/** Saves one figure. Also adds a product that was found on the shelf but not expected there. */
export async function saveCounted(id: string, i: { variantId: string; countedQty: number | null }, actorId: string) {
  return db.transaction(async (tx) => {
    const c = await lockOpen(tx, id), { v, slabs } = await trackedVariant(tx, i.variantId)
    if (slabs) throw badRequest('Numbered slabs are checked one by one, not counted')
    if (i.countedQty !== null) whole(v.stockUnit, i.countedQty)
    await tx.insert(inventory).values({ variantId: i.variantId, warehouseId: c.warehouseId }).onConflictDoNothing()
    const [bal] = await tx.select().from(inventory).where(and(eq(inventory.variantId, i.variantId), eq(inventory.warehouseId, c.warehouseId))).for('update')
    const set = { countedQty: i.countedQty, systemQty: bal!.onHand, countedBy: i.countedQty === null ? null : actorId, countedAt: i.countedQty === null ? null : new Date() }
    await tx.insert(stockCountItems).values({ countId: id, variantId: i.variantId, ...set }).onConflictDoUpdate({ target: [stockCountItems.countId, stockCountItems.variantId], set })
    return { systemQty: bal!.onHand }
  })
}
/** Corrects every difference in one go. Products nobody counted are left as they are. */
export async function applyCount(id: string, actorId: string) {
  return db.transaction(async (tx) => {
    const c = await lockOpen(tx, id), items = await tx.select({ x: stockCountItems, name: products.name }).from(stockCountItems).innerJoin(productVariants, eq(productVariants.id, stockCountItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).where(eq(stockCountItems.countId, id)).orderBy(asc(stockCountItems.variantId))
    if (!items.some(({ x }) => x.countedQty !== null)) throw badRequest('Count at least one product first')
    let changed = 0
    for (const { x, name } of items) {
      if (x.countedQty === null || x.countedQty === x.systemQty) continue
      const [adj] = await tx.insert(stockAdjustments).values({ variantId: x.variantId, warehouseId: c.warehouseId, countedQty: x.countedQty, systemQty: x.systemQty, reason: `Stock count ${c.number}`, createdBy: actorId }).returning()
      try { await tx.transaction((sp) => applyMovement(sp, { variantId: x.variantId, warehouseId: c.warehouseId, type: 'adjustment', onHand: Math.round((x.countedQty! - x.systemQty) * 1000) / 1000, note: `Stock count ${c.number}`, referenceType: 'adjustment', referenceId: adj!.id, actorId })) }
      catch (e) { if ((e as { code?: string }).code === 'insufficient_stock') throw conflict(`${name} has less free stock than the count takes away. Release its orders or count it again.`); throw e }
      changed++
    }
    await tx.update(stockCounts).set({ status: 'applied', closedBy: actorId, closedAt: new Date() }).where(eq(stockCounts.id, id))
    return { changed, number: c.number }
  })
}
export const cancelCount = (id: string, actorId: string) => db.transaction(async (tx) => { await lockOpen(tx, id); await tx.update(stockCounts).set({ status: 'cancelled', closedBy: actorId, closedAt: new Date() }).where(eq(stockCounts.id, id)) })
