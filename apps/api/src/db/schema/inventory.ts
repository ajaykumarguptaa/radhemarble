import { boolean, check, index, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { MOVEMENT_TYPES } from '@showroom/shared'
import { createdAt, id, money, qty, ts, updatedAt } from './_helpers.ts'
import { users } from './auth.ts'
import { categories, mediaAssets, productVariants } from './catalog.ts'
import { orderItems, orders } from './sales.ts'

export const movementType = pgEnum('movement_type', MOVEMENT_TYPES)

export const warehouses = pgTable('warehouses', {
  id: id(), code: text().notNull().unique(), name: text().notNull(), address: text().notNull().default(''), contactName: text(), contactPhone: text(),
  isActive: boolean().notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
})

/**
 * Balance per variant and warehouse. Written only by the stock ledger service, in the
 * same transaction as a stock_movements row. The checks are the last line of defence
 * against overselling.
 */
export const inventory = pgTable('inventory', {
  id: id(), variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  onHand: qty().notNull().default(0), reserved: qty().notNull().default(0), damaged: qty().notNull().default(0),
  /** Moving average purchase cost per stock unit, used for valuation. */
  avgCost: money().notNull().default('0'), /** Where in the godown it stands. */ rackLocation: text(), updatedAt: updatedAt(),
}, (t) => [
  unique('inventory_variant_warehouse_uq').on(t.variantId, t.warehouseId), index().on(t.warehouseId),
  check('inventory_on_hand_ck', sql`${t.onHand} >= 0`), check('inventory_damaged_ck', sql`${t.damaged} >= 0`),
  check('inventory_reserved_ck', sql`${t.reserved} >= 0 and ${t.reserved} <= ${t.onHand}`),
])

export const inventoryBatches = pgTable('inventory_batches', {
  id: id(), variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  batchNumber: text().notNull(), receivedQty: qty().notNull().default(0), unitCost: money(), receivedAt: createdAt(),
}, (t) => [unique('batches_uq').on(t.variantId, t.warehouseId, t.batchNumber)])

export const inventorySlabs = pgTable('inventory_slabs', {
  id: id(), slabNumber: text().notNull().unique(),
  variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  batchId: uuid().references(() => inventoryBatches.id, { onDelete: 'set null' }),
  lengthMm: qty().notNull(), widthMm: qty().notNull(), thicknessMm: qty().notNull(),
  areaSqft: qty().generatedAlwaysAs(sql`round((length_mm * width_mm) / 92903.04, 3)`),
  colour: text(), finish: text(), imageId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }),
  purchaseCost: money(), sellingPrice: money().notNull(), rackLocation: text(),
  status: text({ enum: ['available', 'reserved', 'sold', 'damaged'] }).notNull().default('available'),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.variantId, t.status), check('slabs_dims_ck', sql`${t.lengthMm} > 0 and ${t.widthMm} > 0 and ${t.thicknessMm} > 0`)])

/** Append-only: a trigger rejects UPDATE and DELETE. */
export const stockMovements = pgTable('stock_movements', {
  id: id(), variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  batchId: uuid().references(() => inventoryBatches.id), slabId: uuid().references(() => inventorySlabs.id),
  type: movementType().notNull(),
  onHandDelta: qty().notNull().default(0), reservedDelta: qty().notNull().default(0), damagedDelta: qty().notNull().default(0),
  onHandAfter: qty().notNull(), reservedAfter: qty().notNull(), damagedAfter: qty().notNull(),
  referenceType: text(), referenceId: uuid(), note: text(), /** Photo taken as proof, such as the damage. */ imageId: uuid().references(() => mediaAssets.id, { onDelete: 'restrict' }), actorId: uuid(), createdAt: createdAt(),
}, (t) => [index().on(t.variantId, t.createdAt), index().on(t.createdAt), index().on(t.referenceType, t.referenceId)])

export const stockReservations = pgTable('stock_reservations', {
  id: id(), orderId: uuid().notNull().references(() => orders.id, { onDelete: 'restrict' }),
  orderItemId: uuid().notNull().references(() => orderItems.id, { onDelete: 'restrict' }),
  variantId: uuid().notNull().references(() => productVariants.id), warehouseId: uuid().notNull().references(() => warehouses.id),
  slabId: uuid().references(() => inventorySlabs.id), quantity: qty().notNull(),
  status: text({ enum: ['active', 'released', 'fulfilled'] }).notNull().default('active'), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [
  index().on(t.orderId),
  uniqueIndex('reservations_live_slab_uq').on(t.slabId).where(sql`${t.status} = 'active' and ${t.slabId} is not null`),
  check('reservations_qty_ck', sql`${t.quantity} > 0`),
])

export const stockAdjustments = pgTable('stock_adjustments', {
  id: id(), variantId: uuid().notNull().references(() => productVariants.id), warehouseId: uuid().notNull().references(() => warehouses.id),
  countedQty: qty().notNull(), systemQty: qty().notNull(), reason: text().notNull(),
  createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), createdAt: createdAt(),
}, (t) => [index().on(t.variantId)])

export const stockTransfers = pgTable('stock_transfers', {
  id: id(), variantId: uuid().notNull().references(() => productVariants.id),
  fromWarehouseId: uuid().notNull().references(() => warehouses.id), toWarehouseId: uuid().notNull().references(() => warehouses.id),
  slabId: uuid().references(() => inventorySlabs.id), quantity: qty().notNull(), note: text(),
  /** Items moved together share a challan number. */
  number: text(), vehicle: text(),
  createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), createdAt: createdAt(),
}, (t) => [index().on(t.number), check('transfers_distinct_ck', sql`${t.fromWarehouseId} <> ${t.toWarehouseId}`), check('transfers_qty_ck', sql`${t.quantity} > 0`)])

/** A physical count of one godown. One may be open per godown, so the same shortage is never corrected twice. */
export const stockCounts = pgTable('stock_counts', {
  id: id(), number: text().notNull().unique(), warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  /** Empty means the whole godown. */
  categoryId: uuid().references(() => categories.id, { onDelete: 'set null' }), status: text({ enum: ['open', 'applied', 'cancelled'] }).notNull().default('open'), note: text(),
  createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), closedBy: uuid().references(() => users.id, { onDelete: 'set null' }), closedAt: ts(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex('stock_counts_one_open_uq').on(t.warehouseId).where(sql`${t.status} = 'open'`), index().on(t.createdAt)])
export const stockCountItems = pgTable('stock_count_items', {
  id: id(), countId: uuid().notNull().references(() => stockCounts.id, { onDelete: 'cascade' }), variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  /** The balance at the moment of counting. Sales made afterwards do not disturb the difference. */
  systemQty: qty().notNull().default(0), countedQty: qty(), countedBy: uuid().references(() => users.id, { onDelete: 'set null' }), countedAt: ts(),
}, (t) => [unique('stock_count_items_uq').on(t.countId, t.variantId), check('stock_count_items_ck', sql`${t.countedQty} is null or ${t.countedQty} >= 0`)])
