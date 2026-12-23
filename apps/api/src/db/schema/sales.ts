import { type AnyPgColumn, check, index, jsonb, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { ORDER_STATUSES, PAYMENT_METHODS, QUOTE_STATUSES } from '@showroom/shared'
import { createdAt, id, money, percent, qty, ts, updatedAt } from './_helpers.ts'
import { users } from './auth.ts'
import { mediaAssets, productVariants, stockUnit } from './catalog.ts'
import { inventorySlabs, warehouses } from './inventory.ts'

export type AddressSnapshot = { name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string }
export const orderStatus = pgEnum('order_status', ORDER_STATUSES)
export const quoteStatus = pgEnum('quote_status', QUOTE_STATUSES)
export const paymentMethod = pgEnum('payment_method', PAYMENT_METHODS)

export const carts = pgTable('carts', {
  id: id(), userId: uuid().unique().references(() => users.id, { onDelete: 'cascade' }), tokenHash: text().unique(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [check('carts_owner_ck', sql`${t.userId} is not null or ${t.tokenHash} is not null`)])
export const cartItems = pgTable('cart_items', {
  id: id(), cartId: uuid().notNull().references(() => carts.id, { onDelete: 'cascade' }),
  variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'cascade' }),
  slabId: uuid().references((): AnyPgColumn => inventorySlabs.id, { onDelete: 'cascade' }), quantity: qty().notNull(), createdAt: createdAt(),
}, (t) => [unique('cart_items_uq').on(t.cartId, t.variantId, t.slabId).nullsNotDistinct(), check('cart_items_qty_ck', sql`${t.quantity} > 0`)])

export const orders = pgTable('orders', {
  id: id(), number: text().notNull().unique(), userId: uuid().references(() => users.id, { onDelete: 'restrict' }),
  customerName: text().notNull(), customerEmail: text(), customerPhone: text().notNull(),
  status: orderStatus().notNull().default('pending'), paymentMethod: paymentMethod().notNull(),
  paymentStatus: text({ enum: ['unpaid', 'paid', 'partially_refunded', 'refunded'] }).notNull().default('unpaid'),
  subtotal: money().notNull(), discount: money().notNull().default('0'), tax: money().notNull(), delivery: money().notNull().default('0'), total: money().notNull(),
  shippingAddress: jsonb().$type<AddressSnapshot>().notNull(), billingAddress: jsonb().$type<AddressSnapshot>().notNull(),
  notes: text(), trackingInfo: text(), quotationId: uuid().unique().references((): AnyPgColumn => quotations.id, { onDelete: 'restrict' }),
  /** Makes a retried checkout return the first order instead of creating a second one. */
  idempotencyKey: text(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.userId), index().on(t.status), index().on(t.createdAt), uniqueIndex('orders_idem_uq').on(t.userId, t.idempotencyKey)])
export const orderItems = pgTable('order_items', {
  id: id(), orderId: uuid().notNull().references(() => orders.id, { onDelete: 'cascade' }),
  variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  slabId: uuid().references((): AnyPgColumn => inventorySlabs.id, { onDelete: 'restrict' }),
  productName: text().notNull(), variantName: text().notNull(), sku: text().notNull(), stockUnit: stockUnit().notNull(),
  quantity: qty().notNull(), unitPrice: money().notNull(), taxRate: percent().notNull(), lineTotal: money().notNull(),
}, (t) => [index().on(t.orderId), index().on(t.variantId), check('order_items_qty_ck', sql`${t.quantity} > 0`)])
export const orderEvents = pgTable('order_events', {
  id: id(), orderId: uuid().notNull().references(() => orders.id, { onDelete: 'cascade' }), status: text().notNull(), note: text(), actorId: uuid(), createdAt: createdAt(),
}, (t) => [index().on(t.orderId)])
export const payments = pgTable('payments', {
  id: id(), orderId: uuid().notNull().references(() => orders.id, { onDelete: 'restrict' }), provider: text().notNull(),
  method: paymentMethod().notNull(), amount: money().notNull(), reference: text(),
  status: text({ enum: ['pending', 'confirmed', 'failed', 'refunded'] }).notNull().default('pending'),
  confirmedBy: uuid().references(() => users.id, { onDelete: 'set null' }), confirmedAt: ts(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.orderId), uniqueIndex('payments_provider_ref_uq').on(t.provider, t.reference).where(sql`${t.reference} is not null`)])
export const returns = pgTable('returns', {
  id: id(), number: text().notNull().unique(), orderId: uuid().notNull().references(() => orders.id, { onDelete: 'restrict' }),
  status: text({ enum: ['requested', 'approved', 'rejected', 'completed'] }).notNull().default('requested'),
  reason: text().notNull(), resolutionNote: text(), createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.orderId), index().on(t.status)])
export const returnItems = pgTable('return_items', {
  id: id(), returnId: uuid().notNull().references(() => returns.id, { onDelete: 'cascade' }),
  orderItemId: uuid().notNull().references(() => orderItems.id, { onDelete: 'restrict' }), quantity: qty().notNull(),
  /** Filled at inspection. Only the restocked part becomes sellable again. */
  restockedQty: qty().notNull().default(0), damagedQty: qty().notNull().default(0),
  warehouseId: uuid().references((): AnyPgColumn => warehouses.id),
}, (t) => [index().on(t.returnId), check('return_items_ck', sql`${t.quantity} > 0 and ${t.restockedQty} + ${t.damagedQty} <= ${t.quantity}`)])

export const quotations = pgTable('quotations', {
  id: id(), number: text().notNull().unique(), userId: uuid().references(() => users.id, { onDelete: 'set null' }),
  customerName: text().notNull(), customerEmail: text(), customerPhone: text().notNull(), city: text(), projectDetails: text().notNull().default(''),
  status: quoteStatus().notNull().default('requested'), assignedTo: uuid().references(() => users.id, { onDelete: 'set null' }),
  subtotal: money().notNull().default('0'), discount: money().notNull().default('0'), tax: money().notNull().default('0'), delivery: money().notNull().default('0'), total: money().notNull().default('0'),
  terms: text().notNull().default(''), validUntil: ts(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.userId), index().on(t.status), index().on(t.createdAt)])
export const quotationItems = pgTable('quotation_items', {
  id: id(), quotationId: uuid().notNull().references(() => quotations.id, { onDelete: 'cascade' }),
  variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  slabId: uuid().references((): AnyPgColumn => inventorySlabs.id, { onDelete: 'restrict' }),
  description: text().notNull(), quantity: qty().notNull(), unitPrice: money(), taxRate: percent().notNull(),
}, (t) => [index().on(t.quotationId), check('quotation_items_qty_ck', sql`${t.quantity} > 0`)])
export const quotationAttachments = pgTable('quotation_attachments', {
  id: id(), quotationId: uuid().notNull().references(() => quotations.id, { onDelete: 'cascade' }), assetId: uuid().notNull().references(() => mediaAssets.id, { onDelete: 'restrict' }),
}, (t) => [index().on(t.quotationId), index().on(t.assetId)])
export const quotationEvents = pgTable('quotation_events', {
  id: id(), quotationId: uuid().notNull().references(() => quotations.id, { onDelete: 'cascade' }), status: text().notNull(), note: text(), actorId: uuid(), createdAt: createdAt(),
}, (t) => [index().on(t.quotationId)])
