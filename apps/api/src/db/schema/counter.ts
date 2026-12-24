/** Sales made in person and entered by staff. Online orders live in `orders`. */
import { boolean, check, date, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { PAID_BY } from '@showroom/shared'
import { createdAt, id, money, percent, qty, ts, updatedAt } from './_helpers.ts'
import { users } from './auth.ts'
import { productVariants, stockUnit } from './catalog.ts'
import { inventorySlabs, warehouses } from './inventory.ts'

const by = () => uuid().references(() => users.id, { onDelete: 'set null' })
/** One running account (khata) per customer. The phone number identifies the person; without one the name does. */
export const customerAccounts = pgTable('customer_accounts', {
  id: id(), name: text().notNull(), phone: text(), /** Last ten digits, so one person has one account however the number was typed. */ phoneKey: text().unique(),
  address: text(), note: text(), language: text({ enum: ['hinglish', 'hi', 'en'] }), remindersOff: boolean().notNull().default(false), /** The day they said they will pay. */ promisedOn: date(),
  /** Hidden from the lists, never erased: bills and receipts must stay on record. */ deletedAt: ts(),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index('customer_accounts_name_idx').on(sql`lower(${t.name})`)])
/** Still owed = total - returned - paid - written off. Negative means money is due back to the customer. */
export const sales = pgTable('sales', {
  id: id(), number: text().notNull().unique(), soldOn: date().notNull(), status: text({ enum: ['completed', 'cancelled'] }).notNull().default('completed'),
  customerName: text().notNull(), customerPhone: text(), customerGstin: text(), customerAddress: text(),
  /** The shop's GSTIN on the day, so an old invoice never changes. Empty means a plain bill. */ sellerGstin: text(), /** GST state code. Differs from the seller's state when IGST applies. */ placeOfSupply: text(),
  notes: text(), cancelReason: text(),
  subtotal: money().notNull(), discount: money().notNull(), tax: money().notNull(), delivery: money().notNull(), total: money().notNull(),
  returnedTotal: money().notNull().default('0'), paidTotal: money().notNull().default('0'), writtenOff: money().notNull().default('0'), pricesIncludeTax: boolean().notNull(),
  accountId: uuid().notNull().references(() => customerAccounts.id, { onDelete: 'restrict' }), /** Empty uses the usual credit days. */ dueOn: date(),
  /** Makes a retried save return the first sale instead of taking stock twice. */
  idempotencyKey: text().notNull().unique(), createdBy: by(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.soldOn), index().on(t.customerPhone), index().on(t.accountId), check('sales_money_ck', sql`${t.total} >= 0 and ${t.paidTotal} >= 0 and ${t.writtenOff} >= 0 and ${t.returnedTotal} between 0 and ${t.total}`)])
export const saleItems = pgTable('sale_items', {
  id: id(), saleId: uuid().notNull().references(() => sales.id, { onDelete: 'cascade' }), variantId: uuid().notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  slabId: uuid().references(() => inventorySlabs.id, { onDelete: 'restrict' }), warehouseId: uuid().notNull().references(() => warehouses.id, { onDelete: 'restrict' }),
  productName: text().notNull(), variantName: text().notNull(), sku: text().notNull(), hsnCode: text(), stockUnit: stockUnit().notNull(),
  quantity: qty().notNull(), returnedQty: qty().notNull().default(0), unitPrice: money().notNull(), taxRate: percent().notNull(),
  lineTotal: money().notNull(), tax: money().notNull(), /** After discount and tax. */ netTotal: money().notNull(), /** Average cost when sold, for profit. */ unitCost: money().notNull(),
}, (t) => [index().on(t.saleId), index().on(t.variantId), check('sale_items_qty_ck', sql`${t.quantity} > 0 and ${t.returnedQty} between 0 and ${t.quantity}`)])
/** Money owed from before this system, or outside a bill. */
export const oldDues = pgTable('old_dues', {
  id: id(), number: text().notNull().unique(), accountId: uuid().notNull().references(() => customerAccounts.id, { onDelete: 'restrict' }), day: date().notNull(), dueOn: date(), note: text(),
  amount: money().notNull(), paidTotal: money().notNull().default('0'), writtenOff: money().notNull().default('0'), isCancelled: boolean().notNull().default(false), createdBy: by(), createdAt: createdAt(),
}, (t) => [index().on(t.accountId), check('old_dues_ck', sql`${t.amount} > 0 and ${t.paidTotal} >= 0 and ${t.writtenOff} >= 0 and ${t.paidTotal} + ${t.writtenOff} <= ${t.amount}`)])
/** One payment from a customer. How it was spread over bills is in `sale_payments`. A wrong one is voided, never deleted. */
export const dueReceipts = pgTable('due_receipts', {
  id: id(), number: text().notNull().unique(), accountId: uuid().notNull().references(() => customerAccounts.id, { onDelete: 'restrict' }), amount: money().notNull(), waived: money().notNull().default('0'),
  method: text({ enum: PAID_BY }).notNull(), reference: text(), note: text(), receivedOn: date().notNull(), voidedAt: ts(), voidReason: text(), idempotencyKey: text().notNull().unique(), createdBy: by(), createdAt: createdAt(),
}, (t) => [index().on(t.accountId), index().on(t.receivedOn), check('due_receipts_ck', sql`${t.amount} >= 0 and ${t.waived} >= 0 and ${t.amount} + ${t.waived} > 0`)])
export const dueFollowups = pgTable('due_followups', {
  id: id(), accountId: uuid().notNull().references(() => customerAccounts.id, { onDelete: 'cascade' }), kind: text({ enum: ['whatsapp', 'call', 'visit', 'note'] }).notNull(), note: text(), promisedOn: date(), /** Owed at that moment. */ due: money().notNull(), createdBy: by(), createdAt: createdAt(),
}, (t) => [index().on(t.accountId, t.createdAt)])
export const salePayments = pgTable('sale_payments', {
  id: id(), saleId: uuid().references(() => sales.id, { onDelete: 'restrict' }), oldDueId: uuid().references(() => oldDues.id, { onDelete: 'restrict' }), receiptId: uuid().references(() => dueReceipts.id, { onDelete: 'restrict' }),
  /** payment and waiver lower what is owed; refund, reversal and waiver_back raise it. */
  kind: text({ enum: ['payment', 'refund', 'waiver', 'reversal', 'waiver_back'] }).notNull(),
  amount: money().notNull(), /** adjusted: moved between the customer's own bills, no cash. */ method: text({ enum: [...PAID_BY, 'adjusted'] }).notNull(), reference: text(), createdBy: by(), createdAt: createdAt(),
}, (t) => [index().on(t.saleId), index().on(t.oldDueId), index().on(t.receiptId), check('sale_payments_ck', sql`${t.amount} > 0`), check('sale_payments_one_ck', sql`num_nonnulls(${t.saleId}, ${t.oldDueId}) = 1`)])
export const saleReturns = pgTable('sale_returns', {
  id: id(), number: text().notNull().unique(), saleId: uuid().notNull().references(() => sales.id, { onDelete: 'restrict' }), amount: money().notNull(), reason: text().notNull(), createdBy: by(), createdAt: createdAt(),
}, (t) => [index().on(t.saleId)])
export const saleReturnItems = pgTable('sale_return_items', {
  id: id(), saleReturnId: uuid().notNull().references(() => saleReturns.id, { onDelete: 'cascade' }), saleItemId: uuid().notNull().references(() => saleItems.id, { onDelete: 'restrict' }),
  warehouseId: uuid().notNull().references(() => warehouses.id), quantity: qty().notNull(), condition: text({ enum: ['good', 'damaged'] }).notNull(),
  /** The part of the line given back, for the credit note. */ netTotal: money().notNull().default('0'), tax: money().notNull().default('0'),
}, (t) => [index().on(t.saleReturnId), check('sale_return_items_ck', sql`${t.quantity} > 0`)])
/** Bill numbers must run without gaps, so they come from a locked row and not a sequence. */
export const documentCounters = pgTable('document_counters', { key: text().primaryKey(), value: integer().notNull() })
