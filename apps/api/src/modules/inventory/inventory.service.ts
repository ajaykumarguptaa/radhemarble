import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import type { MovementType } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, moneyInput, nextNumber, paged, type PageQuery } from '../../utils/misc.ts'
import { applyMovement, upsertBatch } from './ledger.ts'

const { inventory, inventorySlabs, productVariants, products, warehouses, stockMovements, stockAdjustments, stockTransfers, mediaAssets, users, supplierLedger, suppliers } = schema
const dim = z.coerce.number().positive().max(20_000)
export const slabInput = z.object({
  slabNumber: z.string().trim().min(1).max(60), lengthMm: dim, widthMm: dim, thicknessMm: dim, colour: z.string().trim().max(80).nullish(), finish: z.string().trim().max(80).nullish(),
  imageId: z.uuid().nullish(), purchaseCost: moneyInput.nullish(), sellingPrice: moneyInput, rackLocation: z.string().trim().max(80).nullish(),
})
export type SlabInput = z.infer<typeof slabInput>
type Where = { variantId: string; warehouseId: string }
export type Proof = { imageId?: string | null }
type Ref = { actorId?: string | null; note?: string | null; referenceType?: string; referenceId?: string }

export async function trackedVariant(tx: Tx, variantId: string) {
  const [r] = await tx.select({ v: productVariants, slabs: products.tracksSlabs }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(eq(productVariants.id, variantId))
  if (!r) throw notFound('Variant')
  return r
}
export const whole = (unit: string, n: number) => { if (!['sqft', 'sqm'].includes(unit) && !Number.isInteger(n)) throw badRequest('Quantity must be a whole number for this unit') }

export async function addSlab(tx: Tx, w: Where, s: SlabInput, ref: Ref & { batchId?: string | null; type: MovementType }) {
  const { slabs } = await trackedVariant(tx, w.variantId)
  if (!slabs) throw badRequest('This product is not tracked by slab')
  const [row] = await tx.insert(inventorySlabs).values({ ...s, ...w, batchId: ref.batchId }).onConflictDoNothing({ target: inventorySlabs.slabNumber }).returning()
  if (!row) throw conflict(`Slab number ${s.slabNumber} already exists`)
  await applyMovement(tx, { ...w, ...ref, slabId: row.id, onHand: 1, unitCost: s.purchaseCost })
  return row
}
export async function stockIn(i: Where & { quantity: number; unitCost?: string | null; batchNumber?: string | null; note?: string | null } & Proof, actorId: string) {
  return db.transaction(async (tx) => {
    const { v, slabs } = await trackedVariant(tx, i.variantId)
    if (slabs) throw badRequest('Add slabs one by one with their measurements')
    whole(v.stockUnit, i.quantity)
    const batchId = i.batchNumber ? await upsertBatch(tx, { ...i, batchNumber: i.batchNumber, qty: i.quantity }) : null
    return applyMovement(tx, { variantId: i.variantId, warehouseId: i.warehouseId, type: 'stock_in', onHand: i.quantity, unitCost: i.unitCost, batchId, note: i.note, imageId: i.imageId, actorId })
  })
}
export const createSlab = (w: Where, s: SlabInput, actorId: string) => db.transaction((tx) => addSlab(tx, w, s, { type: 'stock_in', actorId }))
export async function stockOut(i: Where & { quantity: number; kind: 'stock_out' | 'damage'; note: string; slabId?: string | null } & Proof, actorId: string) {
  return db.transaction(async (tx) => {
    const { v, slabs } = await trackedVariant(tx, i.variantId)
    whole(v.stockUnit, i.quantity)
    let quantity = i.quantity
    if (slabs) {
      if (!i.slabId) throw badRequest('Choose the slab')
      const [s] = await tx.update(inventorySlabs).set({ status: i.kind === 'damage' ? 'damaged' : 'sold' }).where(and(eq(inventorySlabs.id, i.slabId), eq(inventorySlabs.variantId, i.variantId), eq(inventorySlabs.warehouseId, i.warehouseId), eq(inventorySlabs.status, 'available'))).returning()
      if (!s) throw conflict('That slab is not available')
      quantity = 1
    }
    return applyMovement(tx, { variantId: i.variantId, warehouseId: i.warehouseId, slabId: i.slabId, type: i.kind, onHand: -quantity, damaged: i.kind === 'damage' ? quantity : 0, note: i.note, imageId: i.imageId, actorId })
  })
}
/** Reconciliation: staff enter what they counted and the ledger records the difference. */
export async function adjust(i: Where & { countedQty: number; reason: string } & Proof, actorId: string) {
  return db.transaction(async (tx) => {
    const { v, slabs } = await trackedVariant(tx, i.variantId)
    if (slabs) throw badRequest('Correct slabs individually, not by count')
    whole(v.stockUnit, i.countedQty)
    await tx.insert(inventory).values({ variantId: i.variantId, warehouseId: i.warehouseId }).onConflictDoNothing()
    const [row] = await tx.select().from(inventory).where(and(eq(inventory.variantId, i.variantId), eq(inventory.warehouseId, i.warehouseId))).for('update')
    const counting = (await tx.execute<{ number: string }>(sql`select c.number from stock_counts c join stock_count_items x on x.count_id = c.id where c.status = 'open' and c.warehouse_id = ${i.warehouseId} and x.variant_id = ${i.variantId} and x.counted_qty is not null`)).rows[0]
    if (counting) throw conflict(`Stock count ${counting.number} already holds a count for this. Change it there instead.`)
    if (row!.onHand === i.countedQty) throw badRequest('The count already matches the system')
    if (i.countedQty < row!.reserved) throw conflict(`${row!.reserved} are reserved for orders. Release those orders before counting below that.`)
    const [adj] = await tx.insert(stockAdjustments).values({ variantId: i.variantId, warehouseId: i.warehouseId, countedQty: i.countedQty, reason: i.reason, systemQty: row!.onHand, createdBy: actorId }).returning()
    return applyMovement(tx, { variantId: i.variantId, warehouseId: i.warehouseId, type: 'adjustment', onHand: i.countedQty - row!.onHand, note: i.reason, imageId: i.imageId, referenceType: 'adjustment', referenceId: adj!.id, actorId })
  })
}
export type TransferInput = { fromWarehouseId: string; toWarehouseId: string; note?: string | null; vehicle?: string | null; items: { variantId: string; quantity: number; slabId?: string | null }[] }
/** Moves every item or none. Both godowns change in one transaction, so stock is never lost in between. */
export async function transfer({ items, ...head }: TransferInput, actorId: string) {
  if (head.fromWarehouseId === head.toWarehouseId) throw badRequest('Choose two different godowns')
  return db.transaction(async (tx) => {
    const number = await nextNumber(tx, 'TR'), key = (x: TransferInput['items'][number]) => x.variantId + (x.slabId ?? '')
    if (new Set(items.map(key)).size !== items.length) throw badRequest('Each item can be listed once')
    // Lock every row in id order so opposite transfers cannot deadlock.
    const ids = [...new Set(items.map((x) => x.variantId))]
    await tx.insert(inventory).values(ids.sort().flatMap((variantId) => [head.fromWarehouseId, head.toWarehouseId].sort().map((warehouseId) => ({ variantId, warehouseId })))).onConflictDoNothing()
    await tx.select().from(inventory).where(and(inArray(inventory.variantId, ids), inArray(inventory.warehouseId, [head.fromWarehouseId, head.toWarehouseId]))).orderBy(asc(inventory.id)).for('update')
    for (const i of [...items].sort((a, b) => key(a).localeCompare(key(b)))) {
      const { v, slabs } = await trackedVariant(tx, i.variantId)
      whole(v.stockUnit, i.quantity)
      let quantity = i.quantity, cost: string | null = null
      if (slabs) {
        const [s] = i.slabId ? await tx.update(inventorySlabs).set({ warehouseId: head.toWarehouseId }).where(and(eq(inventorySlabs.id, i.slabId), eq(inventorySlabs.variantId, i.variantId), eq(inventorySlabs.warehouseId, head.fromWarehouseId), eq(inventorySlabs.status, 'available'))).returning() : []
        if (!s) throw conflict('Choose an available slab to transfer')
        quantity = 1; cost = s.purchaseCost
      }
      const [t] = await tx.insert(stockTransfers).values({ ...head, ...i, quantity, number, createdBy: actorId }).returning()
      const m = { variantId: i.variantId, slabId: i.slabId, referenceType: 'transfer', referenceId: t!.id, note: head.note ? `${number}: ${head.note}` : number, actorId }
      const src = await applyMovement(tx, { ...m, warehouseId: head.fromWarehouseId, type: 'transfer_out', onHand: -quantity })
      await applyMovement(tx, { ...m, warehouseId: head.toWarehouseId, type: 'transfer_in', onHand: quantity, unitCost: cost ?? src.avgCost })
    }
    return { number }
  })
}
export async function listTransfers(q: PageQuery & { warehouseId?: string }) {
  const where = sql`t.number is not null ${q.warehouseId ? sql`and (t.from_warehouse_id = ${q.warehouseId} or t.to_warehouse_id = ${q.warehouseId})` : sql``} ${q.q ? sql`and (t.number ilike ${like(q.q)} or t.vehicle ilike ${like(q.q)} or p.name ilike ${like(q.q)})` : sql``}`
  const from = sql`from stock_transfers t join product_variants v on v.id = t.variant_id join products p on p.id = v.product_id join warehouses f on f.id = t.from_warehouse_id join warehouses w on w.id = t.to_warehouse_id left join users u on u.id = t.created_by`
  const [items, n] = await Promise.all([
    db.execute(sql`select t.number, min(f.name) as "from", min(w.name) as "to", min(t.vehicle) as vehicle, min(t.note) as note, min(u.name) as actor, min(t.created_at) as "createdAt", string_agg(p.name || ' × ' || trim_scale(t.quantity), ', ' order by p.name) as summary, count(*)::int as lines ${from} where ${where} group by t.number order by min(t.created_at) desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
    db.execute<{ n: number }>(sql`select count(distinct t.number)::int as n ${from} where ${where}`)])
  return paged(items.rows, n.rows[0]!.n, q)
}
export async function getTransfer(number: string) {
  const f = alias(warehouses, 'f'), w = alias(warehouses, 'w')
  const rows = await db.select({ t: stockTransfers, from: f, to: w, productName: products.name, variantName: productVariants.name, sku: productVariants.sku, stockUnit: productVariants.stockUnit, slabNumber: inventorySlabs.slabNumber }).from(stockTransfers)
    .innerJoin(f, eq(f.id, stockTransfers.fromWarehouseId)).innerJoin(w, eq(w.id, stockTransfers.toWarehouseId)).innerJoin(productVariants, eq(productVariants.id, stockTransfers.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).leftJoin(inventorySlabs, eq(inventorySlabs.id, stockTransfers.slabId)).where(eq(stockTransfers.number, number)).orderBy(products.name)
  if (!rows.length) throw notFound('Transfer')
  return { number, from: rows[0]!.from, to: rows[0]!.to, vehicle: rows[0]!.t.vehicle, note: rows[0]!.t.note, createdAt: rows[0]!.t.createdAt, items: rows.map(({ t, from: _f, to: _t, ...r }) => ({ ...r, quantity: t.quantity })) }
}
/** What each godown holds now. */
export const warehouseSummary = async () => (await db.execute(sql`select w.id, w.name, w.code, w.address, w.contact_name as "contactName", w.contact_phone as "contactPhone", w.is_active as "isActive",
    count(i.id) filter (where i.on_hand > 0)::int as items, coalesce(sum(i.on_hand * i.avg_cost), 0)::numeric(16,2) as value, count(i.id) filter (where i.damaged > 0)::int as "damagedItems",
    (select count(*)::int from inventory_slabs s where s.warehouse_id = w.id and s.status in ('available', 'reserved')) as slabs,
    (select count(*)::int from purchase_orders o where o.warehouse_id = w.id and o.status in ('approved', 'partially_received')) as incoming,
    (select max(m.created_at) from stock_movements m where m.warehouse_id = w.id) as "lastMovement"
  from warehouses w left join inventory i on i.warehouse_id = w.id group by w.id order by w.is_active desc, w.name`)).rows
export async function supplierReturn(i: Where & { supplierId: string; quantity: number; source: 'good' | 'damaged'; credit: string; note: string }, actorId: string) {
  return db.transaction(async (tx) => {
    const { v, slabs } = await trackedVariant(tx, i.variantId)
    if (slabs && i.source === 'good') throw badRequest('Mark the slab as damaged first, then return it')
    whole(v.stockUnit, i.quantity)
    if (!(await tx.$count(suppliers, eq(suppliers.id, i.supplierId)))) throw notFound('Supplier')
    const [l] = await tx.insert(supplierLedger).values({ supplierId: i.supplierId, type: 'return', amount: i.credit, note: i.note, createdBy: actorId }).returning()
    return applyMovement(tx, { variantId: i.variantId, warehouseId: i.warehouseId, type: 'supplier_return', ...(i.source === 'damaged' ? { damaged: -i.quantity } : { onHand: -i.quantity }), note: i.note, referenceType: 'supplier_return', referenceId: l!.id, actorId })
  })
}
const SORTS = { name: sql`"productName", sku`, least: sql`available, "productName", sku`, most: sql`available desc, "productName", sku`, value: sql`value desc, "productName", sku` }
export const STOCK_SORTS = ['name', 'least', 'most', 'value'] as const
/** A category and everything inside it. */
const inside = (id: string) => sql`(with recursive t as (select id from categories where id = ${id} union select c.id from categories c join t on c.parent_id = t.id) select id from t)`
/** One row per variant, including variants that have never been stocked. */
export async function listInventory(q: PageQuery & { variantId?: string; warehouseId?: string; level?: 'low' | 'out' | 'in'; categoryId?: string; sort?: keyof typeof SORTS }) {
  const wh = q.warehouseId ? sql`and i.warehouse_id = ${q.warehouseId}` : sql``
  const base = sql`from (select v.id as "variantId", v.sku, v.name as "variantName", p.id as "productId", p.name as "productName", c.id as "categoryId", c.name as category, p.tracks_slabs as "tracksSlabs", v.stock_unit as "stockUnit", v.min_stock::float8 as "minStock", v.coverage_sqft::float8 as "coverageSqft", v.price, v.price_unit as "priceUnit", v.discount_percent::float8 as "discountPercent", p.tax_rate::float8 as "taxRate",
      coalesce(json_agg(json_build_object('id', w.id, 'name', w.name, 'available', (i.on_hand - i.reserved)::float8, 'rack', i.rack_location) order by i.on_hand - i.reserved desc) filter (where i.on_hand > 0), '[]') as places,
      coalesce(sum(i.on_hand), 0)::float8 as "onHand", coalesce(sum(i.reserved), 0)::float8 as reserved, coalesce(sum(i.damaged), 0)::float8 as damaged, coalesce(sum(i.on_hand - i.reserved), 0)::float8 as available, coalesce(sum(i.on_hand * i.avg_cost), 0)::numeric(16,2) as value,
      (select m.secure_url from product_images pi join media_assets m on m.id = pi.asset_id where pi.product_id = p.id order by pi.sort_order limit 1) as image
      from product_variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id left join inventory i on i.variant_id = v.id ${wh} left join warehouses w on w.id = i.warehouse_id
      where p.deleted_at is null and p.status <> 'archived' and v.is_active ${q.variantId ? sql`and v.id = ${q.variantId}` : sql``} ${q.categoryId ? sql`and p.category_id in ${inside(q.categoryId)}` : sql``} ${q.q ? sql`and concat_ws(' ', p.name, v.name, v.sku) ilike ${like(q.q)}` : sql``}
      group by v.id, p.id, c.id) t ${q.level === 'in' ? sql`where "onHand" > 0 or damaged > 0` : q.level === 'out' ? sql`where available <= 0` : q.level === 'low' ? sql`where available > 0 and available <= "minStock"` : sql``}`
  const [items, n] = await Promise.all([
    db.execute(sql`select * ${base} order by ${SORTS[q.sort ?? 'name']} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`), db.execute<{ n: number }>(sql`select count(*)::int as n ${base}`)])
  return paged(items.rows, n.rows[0]!.n, q)
}
export async function variantStock(variantId: string) {
  return db.select({ warehouseId: warehouses.id, warehouse: warehouses.name, onHand: inventory.onHand, reserved: inventory.reserved, damaged: inventory.damaged, avgCost: inventory.avgCost, rackLocation: inventory.rackLocation }).from(inventory).innerJoin(warehouses, eq(warehouses.id, inventory.warehouseId)).where(eq(inventory.variantId, variantId)).orderBy(warehouses.name)
}
export async function listMovements(q: PageQuery & { variantId?: string; type?: MovementType; warehouseId?: string }) {
  const where = and(q.variantId ? eq(stockMovements.variantId, q.variantId) : undefined, q.type && eq(stockMovements.type, q.type), q.warehouseId ? eq(stockMovements.warehouseId, q.warehouseId) : undefined,
    q.q ? or(ilike(products.name, like(q.q)), ilike(productVariants.sku, like(q.q))) : undefined)
  const from = db.select({ m: stockMovements, sku: productVariants.sku, variantName: productVariants.name, stockUnit: productVariants.stockUnit, productName: products.name, warehouse: warehouses.name, actor: users.name, slabNumber: inventorySlabs.slabNumber, photo: mediaAssets.secureUrl })
    .from(stockMovements).innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).innerJoin(warehouses, eq(warehouses.id, stockMovements.warehouseId))
    .leftJoin(users, eq(users.id, stockMovements.actorId)).leftJoin(inventorySlabs, eq(inventorySlabs.id, stockMovements.slabId)).leftJoin(mediaAssets, eq(mediaAssets.id, stockMovements.imageId)).where(where)
  const [items, total] = await Promise.all([
    from.orderBy(desc(stockMovements.createdAt), desc(stockMovements.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)::int` }).from(stockMovements).innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).where(where)])
  return paged(items.map(({ m, ...r }) => ({ ...m, ...r })), total[0]!.n, q)
}
const slabImage = { url: mediaAssets.secureUrl, alt: mediaAssets.altText, width: mediaAssets.width, height: mediaAssets.height }
/** Public view: no cost and no rack location. */
export const publicSlabs = (productId: string) =>
  db.select({ id: inventorySlabs.id, variantId: inventorySlabs.variantId, slabNumber: inventorySlabs.slabNumber, lengthMm: inventorySlabs.lengthMm, widthMm: inventorySlabs.widthMm, thicknessMm: inventorySlabs.thicknessMm, areaSqft: inventorySlabs.areaSqft, colour: inventorySlabs.colour, finish: inventorySlabs.finish, sellingPrice: inventorySlabs.sellingPrice, status: inventorySlabs.status, image: slabImage })
    .from(inventorySlabs).innerJoin(productVariants, eq(productVariants.id, inventorySlabs.variantId)).innerJoin(warehouses, and(eq(warehouses.id, inventorySlabs.warehouseId), eq(warehouses.isActive, true))).leftJoin(mediaAssets, eq(mediaAssets.id, inventorySlabs.imageId))
    .where(and(eq(productVariants.productId, productId), or(eq(inventorySlabs.status, 'available'), eq(inventorySlabs.status, 'reserved')))).orderBy(inventorySlabs.status, inventorySlabs.slabNumber)
export async function adminSlabs(q: PageQuery & { variantId?: string; warehouseId?: string; status?: 'available' | 'reserved' | 'sold' | 'damaged' }) {
  const where = and(q.variantId ? eq(inventorySlabs.variantId, q.variantId) : undefined, q.warehouseId ? eq(inventorySlabs.warehouseId, q.warehouseId) : undefined, q.status && eq(inventorySlabs.status, q.status), q.q ? ilike(inventorySlabs.slabNumber, like(q.q)) : undefined)
  const [items, total] = await Promise.all([
    db.select({ slab: inventorySlabs, productName: products.name, variantName: productVariants.name, warehouse: warehouses.name, image: mediaAssets.secureUrl }).from(inventorySlabs).innerJoin(productVariants, eq(productVariants.id, inventorySlabs.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).innerJoin(warehouses, eq(warehouses.id, inventorySlabs.warehouseId)).leftJoin(mediaAssets, eq(mediaAssets.id, inventorySlabs.imageId))
      .where(where).orderBy(desc(inventorySlabs.createdAt), inventorySlabs.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.$count(inventorySlabs, where)])
  return paged(items.map(({ slab, ...r }) => ({ ...slab, ...r })), total, q)
}
export async function updateSlab(id: string, p: { sellingPrice?: string; rackLocation?: string | null; imageId?: string | null }) {
  const [r] = await db.update(inventorySlabs).set(p).where(eq(inventorySlabs.id, id)).returning()
  if (!r) throw notFound('Slab')
  return r
}
