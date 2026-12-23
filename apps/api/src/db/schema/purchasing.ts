import { date, boolean, check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { createdAt, id, money, percent, qty, ts, updatedAt } from './_helpers.ts'
import { users } from './auth.ts'
import { productVariants } from './catalog.ts'
import { warehouses } from './inventory.ts'

export const suppliers = pgTable('suppliers', {
  id: id(), businessName: text().notNull(), contactPerson: text(), phone: text(), email: text(), address: text(), gstin: text(), notes: text(),
  isActive: boolean().notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
})
export const purchaseOrders = pgTable('purchase_orders', {
  id: id(), number: text().notNull().unique(), supplierId: uuid().notNull().references(() => suppliers.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  status: text({ enum: ['draft', 'approved', 'partially_received', 'received', 'cancelled'] }).notNull().default('draft'),
  subtotal: money().notNull(), tax: money().notNull(), total: money().notNull(), notes: text(), expectedAt: ts(), idempotencyKey: text().unique(),
  createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), approvedBy: uuid().references(() => users.id, { onDelete: 'set null' }), approvedAt: ts(),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.supplierId), index().on(t.status)])
export const purchaseOrderItems = pgTable('purchase_order_items', {
  id: id(), purchaseOrderId: uuid().notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  quantity: qty().notNull(), receivedQty: qty().notNull().default(0), unitCost: money().notNull(), taxRate: percent().notNull().default(18),
}, (t) => [index().on(t.purchaseOrderId), check('po_items_received_ck', sql`${t.receivedQty} >= 0 and ${t.receivedQty} <= ${t.quantity}`), check('po_items_qty_ck', sql`${t.quantity} > 0`)])
export const goodsReceipts = pgTable('goods_receipts', {
  id: id(), number: text().notNull().unique(), purchaseOrderId: uuid().notNull().references(() => purchaseOrders.id, { onDelete: 'restrict' }),
  supplierInvoice: text(), billDate: date(), notes: text(), receivedBy: uuid().references(() => users.id, { onDelete: 'set null' }), createdAt: createdAt(),
}, (t) => [index().on(t.purchaseOrderId)])
export const goodsReceiptItems = pgTable('goods_receipt_items', {
  id: id(), goodsReceiptId: uuid().notNull().references(() => goodsReceipts.id, { onDelete: 'cascade' }),
  purchaseOrderItemId: uuid().notNull().references(() => purchaseOrderItems.id, { onDelete: 'restrict' }),
  acceptedQty: qty().notNull(), damagedQty: qty().notNull().default(0), batchNumber: text(),
}, (t) => [index().on(t.goodsReceiptId)])
/** Supplier balance = receipts − returns − payments, always derived from these rows. */
export const supplierLedger = pgTable('supplier_ledger', {
  id: id(), supplierId: uuid().notNull().references(() => suppliers.id, { onDelete: 'restrict' }),
  type: text({ enum: ['receipt', 'return', 'payment'] }).notNull(), amount: money().notNull(),
  referenceId: uuid(), note: text(), createdBy: uuid().references(() => users.id, { onDelete: 'set null' }), createdAt: createdAt(),
}, (t) => [index().on(t.supplierId)])
