import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm'
import { computeTotals, fromPaise, toPaise } from '@showroom/shared'
import { db, schema, type Executor } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, nextNumber, paged, type PageQuery } from '../../utils/misc.ts'
import { addSlab, type SlabInput } from '../inventory/inventory.service.ts'
import { applyMovement, upsertBatch } from '../inventory/ledger.ts'

const { purchaseOrders, purchaseOrderItems, goodsReceipts, goodsReceiptItems, suppliers, supplierLedger, productVariants, products, warehouses } = schema
export type POInput = { idempotencyKey?: string; supplierId: string; warehouseId: string; notes?: string | null; expectedAt?: Date | null; items: { variantId: string; quantity: number; unitCost: string; taxRate: number }[] }

export async function createPO(i: POInput, actorId: string, ex: Executor = db) {
  const t = computeTotals(i.items.map((l) => ({ unitPaise: toPaise(l.unitCost), quantity: l.quantity, taxRate: l.taxRate })))
  return ex.transaction(async (tx) => {
    const { items, ...head } = i
    const [po] = await tx.insert(purchaseOrders).values({ ...head, number: await nextNumber(tx, 'PO'), subtotal: fromPaise(t.subtotal), tax: fromPaise(t.tax), total: fromPaise(t.total), createdBy: actorId }).returning()
    await tx.insert(purchaseOrderItems).values(items.map((l) => ({ ...l, purchaseOrderId: po!.id })))
    return po!
  })
}
export async function setPOStatus(id: string, to: 'approved' | 'cancelled', actorId: string, ex: Executor = db) {
  const from = to === 'approved' ? ['draft'] : ['draft', 'approved']
  const [po] = await ex.update(purchaseOrders).set({ status: to, ...(to === 'approved' && { approvedBy: actorId, approvedAt: new Date() }) })
    .where(and(eq(purchaseOrders.id, id), sql`${purchaseOrders.status} in (${sql.join(from.map((s) => sql`${s}`), sql`, `)})`)).returning()
  if (!po) throw conflict(`This purchase order cannot be ${to} any more`)
  return po
}
export type ReceiptInput = { supplierInvoice?: string | null; billDate?: string | null; notes?: string | null; items: { purchaseOrderItemId: string; acceptedQty: number; damagedQty: number; batchNumber?: string | null; slabs?: SlabInput[] }[] }
/** Posts a goods receipt: stock, batches, slabs and supplier balance move together or not at all. */
export async function receiveGoods(poId: string, i: ReceiptInput, actorId: string, ex: Executor = db) {
  return ex.transaction(async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId)).for('update')
    if (!po) throw notFound('Purchase order')
    if (!['approved', 'partially_received'].includes(po.status)) throw conflict('Approve the purchase order before receiving goods')
    const lines = await tx.select({ l: purchaseOrderItems, v: productVariants, slabs: products.tracksSlabs }).from(purchaseOrderItems).innerJoin(productVariants, eq(productVariants.id, purchaseOrderItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).where(eq(purchaseOrderItems.purchaseOrderId, poId)).orderBy(asc(purchaseOrderItems.variantId))
    const received = i.items.filter((x) => x.acceptedQty + x.damagedQty > 0)
    if (!received.length) throw badRequest('Enter at least one received quantity')
    if (received.some((x) => !lines.some((l) => l.l.id === x.purchaseOrderItemId)) || new Set(received.map((x) => x.purchaseOrderItemId)).size !== received.length) throw badRequest('Unknown or repeated purchase order line')
    const [grn] = await tx.insert(goodsReceipts).values({ number: await nextNumber(tx, 'GRN'), purchaseOrderId: poId, supplierInvoice: i.supplierInvoice, billDate: i.billDate, notes: i.notes, receivedBy: actorId }).returning()
    let owed = 0
    for (const { l, v, slabs } of lines) {
      const x = received.find((r) => r.purchaseOrderItemId === l.id)
      if (!x) continue
      const total = x.acceptedQty + x.damagedQty
      if (!['sqft', 'sqm'].includes(v.stockUnit) && !(Number.isInteger(x.acceptedQty) && Number.isInteger(x.damagedQty))) throw badRequest('Quantities must be whole numbers for this unit')
      if (total > l.quantity - l.receivedQty + 1e-6) throw conflict(`${v.sku}: only ${l.quantity - l.receivedQty} still to receive`)
      const w = { variantId: l.variantId, warehouseId: po.warehouseId }
      const ref = { referenceType: 'goods_receipt', referenceId: grn!.id, actorId, note: grn!.number }
      const batchId = x.batchNumber && x.acceptedQty > 0 ? await upsertBatch(tx, { ...w, batchNumber: x.batchNumber, qty: x.acceptedQty, unitCost: l.unitCost }) : null
      if (slabs) {
        if ((x.slabs?.length ?? 0) !== x.acceptedQty) throw badRequest(`${v.sku}: enter details for each of the ${x.acceptedQty} accepted slabs`)
        for (const s of x.slabs ?? []) await addSlab(tx, w, { ...s, purchaseCost: s.purchaseCost ?? l.unitCost }, { ...ref, batchId, type: 'purchase_receipt' })
      } else if (x.acceptedQty > 0) await applyMovement(tx, { ...w, ...ref, batchId, type: 'purchase_receipt', onHand: x.acceptedQty, unitCost: l.unitCost })
      if (x.damagedQty > 0) await applyMovement(tx, { ...w, ...ref, type: 'damage', damaged: x.damagedQty, note: `${grn!.number}: arrived damaged` })
      await tx.insert(goodsReceiptItems).values({ goodsReceiptId: grn!.id, purchaseOrderItemId: l.id, acceptedQty: x.acceptedQty, damagedQty: x.damagedQty, batchNumber: x.batchNumber })
      await tx.update(purchaseOrderItems).set({ receivedQty: sql`${purchaseOrderItems.receivedQty} + ${total}::numeric` }).where(eq(purchaseOrderItems.id, l.id))
      const line = Math.round(toPaise(l.unitCost) * total)
      owed += line + Math.round((line * l.taxRate) / 100)
      l.receivedQty += total
    }
    await tx.insert(supplierLedger).values({ supplierId: po.supplierId, type: 'receipt', amount: fromPaise(owed), referenceId: grn!.id, note: grn!.number, createdBy: actorId })
    await tx.update(purchaseOrders).set({ status: lines.every(({ l }) => l.receivedQty >= l.quantity) ? 'received' : 'partially_received' }).where(eq(purchaseOrders.id, poId))
    return grn!
  })
}
export type PurchaseInput = { idempotencyKey: string; supplier: { id: string } | { businessName: string; phone?: string | null }; warehouseId: string; supplierInvoice?: string | null; billDate: string; notes?: string | null; paid: string; paymentNote?: string | null
  items: { variantId: string; quantity: number; unitCost: string; taxRate: number; batchNumber?: string | null; slabs?: SlabInput[] }[] }
/** A bill whose goods are already in the godown: order, receipt, stock and payment in one step. */
export async function recordPurchase(i: PurchaseInput, actorId: string) {
  return db.transaction(async (tx) => {
    // Two clicks with the same key queue here, and the second gets the first purchase back.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${i.idempotencyKey}, 0))`)
    const [repeat] = await tx.select({ id: purchaseOrders.id, number: purchaseOrders.number, total: purchaseOrders.total }).from(purchaseOrders).where(eq(purchaseOrders.idempotencyKey, i.idempotencyKey))
    if (repeat) return repeat
    if (new Set(i.items.map((x) => x.variantId)).size !== i.items.length) throw badRequest('Each product can be listed once')
    const supplierId = 'id' in i.supplier ? i.supplier.id : (await tx.insert(suppliers).values(i.supplier).returning({ id: suppliers.id }))[0]!.id
    const po = await createPO({ idempotencyKey: i.idempotencyKey, supplierId, warehouseId: i.warehouseId, notes: i.notes, items: i.items.map(({ variantId, quantity, unitCost, taxRate }) => ({ variantId, quantity, unitCost, taxRate })) }, actorId, tx)
    await setPOStatus(po.id, 'approved', actorId, tx)
    const lines = await tx.select({ id: purchaseOrderItems.id, variantId: purchaseOrderItems.variantId }).from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, po.id))
    await receiveGoods(po.id, { supplierInvoice: i.supplierInvoice, billDate: i.billDate, items: i.items.map((x) => ({ purchaseOrderItemId: lines.find((l) => l.variantId === x.variantId)!.id, acceptedQty: x.quantity, damagedQty: 0, batchNumber: x.batchNumber, slabs: x.slabs })) }, actorId, tx)
    if (Number(i.paid) > 0) await recordSupplierPayment(supplierId, i.paid, [po.number, i.paymentNote].filter(Boolean).join(', '), actorId, tx)
    return { id: po.id, number: po.number, total: po.total }
  })
}
const owedSql = sql`sum(case when type = 'receipt' then amount else -amount end)`
export const supplierBalances = async () => (await db.execute<{ id: string; balance: string }>(sql`select supplier_id as id, ${owedSql}::numeric(16,2) as balance from supplier_ledger group by supplier_id`)).rows
export async function listPOs(q: PageQuery & { status?: string; supplierId?: string; warehouseId?: string }) {
  const where = and(q.status ? sql`${purchaseOrders.status} = ${q.status}` : undefined, q.supplierId ? eq(purchaseOrders.supplierId, q.supplierId) : undefined, q.warehouseId ? eq(purchaseOrders.warehouseId, q.warehouseId) : undefined, q.q ? or(ilike(purchaseOrders.number, like(q.q)), ilike(suppliers.businessName, like(q.q))) : undefined)
  const [items, n] = await Promise.all([
    db.select({ id: purchaseOrders.id, number: purchaseOrders.number, status: purchaseOrders.status, total: purchaseOrders.total, createdAt: purchaseOrders.createdAt, supplier: suppliers.businessName, warehouse: warehouses.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId)).where(where).orderBy(desc(purchaseOrders.createdAt), purchaseOrders.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)::int` }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(where)])
  return paged(items, n[0]!.n, q)
}
export async function getPO(id: string) {
  const [po] = await db.select({ po: purchaseOrders, supplier: suppliers.businessName, warehouse: warehouses.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId)).where(eq(purchaseOrders.id, id))
  if (!po) throw notFound('Purchase order')
  const [items, receipts, rItems] = await Promise.all([
    db.select({ l: purchaseOrderItems, sku: productVariants.sku, variantName: productVariants.name, stockUnit: productVariants.stockUnit, productName: products.name, tracksSlabs: products.tracksSlabs }).from(purchaseOrderItems).innerJoin(productVariants, eq(productVariants.id, purchaseOrderItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).where(eq(purchaseOrderItems.purchaseOrderId, id)),
    db.select().from(goodsReceipts).where(eq(goodsReceipts.purchaseOrderId, id)).orderBy(desc(goodsReceipts.createdAt)),
    db.select({ r: goodsReceiptItems }).from(goodsReceiptItems).innerJoin(goodsReceipts, eq(goodsReceipts.id, goodsReceiptItems.goodsReceiptId)).where(eq(goodsReceipts.purchaseOrderId, id))])
  return { ...po.po, supplier: po.supplier, warehouse: po.warehouse, items: items.map(({ l, ...r }) => ({ ...l, ...r })), receipts: receipts.map((r) => ({ ...r, items: rItems.filter((x) => x.r.goodsReceiptId === r.id).map((x) => x.r) })) }
}
export async function supplierAccount(id: string) {
  const entries = await db.select().from(supplierLedger).where(eq(supplierLedger.supplierId, id)).orderBy(desc(supplierLedger.createdAt))
  const balance = entries.reduce((a, e) => a + (e.type === 'receipt' ? 1 : -1) * toPaise(e.amount), 0)
  return { balance: fromPaise(balance), entries }
}
export const recordSupplierPayment = (supplierId: string, amount: string, note: string, actorId: string, ex: Executor = db) => ex.insert(supplierLedger).values({ supplierId, type: 'payment', amount, note, createdBy: actorId })
