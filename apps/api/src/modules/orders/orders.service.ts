import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm'
import { ORDER_TRANSITIONS, fromPaise, humanize, toPaise, type OrderStatus, type PaymentMethod } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import type { AddressSnapshot } from '../../db/schema/sales.ts'
import { activeProvider, type VerifiedPayment } from '../../integrations/payments.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, nextNumber, paged, type PageQuery } from '../../utils/misc.ts'
import type { AuthUser } from '../auth/auth.service.ts'
import { cartTotals, findCart, readLines } from '../cart/cart.service.ts'
import { applyMovement, dispatchOrder, releaseOrder, reserveForOrder } from '../inventory/ledger.ts'
import { getSettings } from '../settings/settings.service.ts'

const { orders, orderItems, orderEvents, payments, cartItems, carts, returns, returnItems, inventorySlabs } = schema
export type CheckoutInput = { shippingAddress: AddressSnapshot; billingAddress?: AddressSnapshot; paymentMethod: PaymentMethod; phone: string; notes?: string; idempotencyKey: string; expectedTotal?: string }

export async function paymentOptions() {
  const { checkout } = await getSettings()
  return { cod: checkout.codEnabled, manual: checkout.manualEnabled, online: checkout.onlineEnabled && activeProvider() !== null, manualInstructions: checkout.manualInstructions }
}
export type NewOrderLine = { variantId: string; slabId: string | null; productName: string; variantName: string; sku: string; stockUnit: (typeof orderItems.$inferInsert)['stockUnit']; quantity: number; unitPaise: number; taxRate: number }

/** Inserts the order and reserves its stock. Shared by checkout and quotation conversion. */
export async function insertOrder(tx: Tx, order: Omit<typeof orders.$inferInsert, 'number'>, lines: NewOrderLine[], actorId: string, note: string) {
  const [row] = await tx.insert(orders).values({ ...order, number: await nextNumber(tx, 'SO') }).returning()
  const items = await tx.insert(orderItems).values(lines.map(({ unitPaise, ...l }) => ({ ...l, orderId: row!.id, unitPrice: fromPaise(unitPaise), lineTotal: fromPaise(Math.round(unitPaise * l.quantity)) }))).returning()
  await reserveForOrder(tx, row!.id, items.map((i) => ({ orderItemId: i.id, variantId: i.variantId, slabId: i.slabId, quantity: i.quantity, label: `${i.productName} (${i.variantName})` })), actorId)
  await tx.insert(orderEvents).values({ orderId: row!.id, status: row!.status, note, actorId })
  return row!
}
export async function placeOrder(user: AuthUser, input: CheckoutInput) {
  const options = await paymentOptions()
  if (!options[input.paymentMethod]) throw badRequest('That payment method is not available')
  const settings = await getSettings()
  const order = await db.transaction(async (tx) => {
    const cart = await findCart({ userId: user.id }, tx)
    if (!cart) throw badRequest('Your cart is empty')
    await tx.select().from(carts).where(eq(carts.id, cart.id)).for('update')
    const [repeat] = await tx.select().from(orders).where(and(eq(orders.userId, user.id), eq(orders.idempotencyKey, input.idempotencyKey)))
    if (repeat) return repeat
    const lines = await readLines(cart.id, tx)
    if (!lines.length) throw badRequest('Your cart is empty')
    const bad = lines.find((l) => l.issue)
    if (bad) throw conflict(`${bad.productName}: ${bad.issue}`, 'cart_changed')
    const t = cartTotals(lines, settings)
    if (input.expectedTotal && toPaise(input.expectedTotal) !== t.total) throw conflict('Prices changed since you opened checkout. Please review the new total.', 'cart_changed')
    const row = await insertOrder(tx, {
      userId: user.id, customerName: user.name, customerEmail: user.email, customerPhone: input.phone, paymentMethod: input.paymentMethod,
      subtotal: fromPaise(t.subtotal), discount: '0', tax: fromPaise(t.tax), delivery: fromPaise(t.delivery), total: fromPaise(t.total),
      shippingAddress: input.shippingAddress, billingAddress: input.billingAddress ?? input.shippingAddress, notes: input.notes, idempotencyKey: input.idempotencyKey,
    }, lines.map((l) => ({ variantId: l.variantId, slabId: l.slabId, productName: l.productName, variantName: l.variantName, sku: l.sku, stockUnit: l.stockUnit, quantity: l.quantity, unitPaise: l.unitPaise!, taxRate: l.taxRate })), user.id, 'Order placed')
    if (input.paymentMethod !== 'online') await tx.insert(payments).values({ orderId: row.id, provider: input.paymentMethod, method: input.paymentMethod, amount: row.total })
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id))
    return row
  })
  return { id: order.id, number: order.number }
}
export async function startOnlinePayment(orderId: string, userId: string) {
  const provider = activeProvider()
  const [o] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
  if (!o) throw notFound('Order')
  if (!provider || o.paymentMethod !== 'online' || o.paymentStatus !== 'unpaid' || o.status === 'cancelled') throw badRequest('This order cannot be paid online')
  const p = await provider.createPayment({ orderId: o.id, orderNumber: o.number, amountPaise: toPaise(o.total) })
  await db.insert(payments).values({ orderId: o.id, provider: provider.name, method: 'online', amount: o.total, reference: p.reference })
  return p.clientPayload
}
export async function recordVerifiedPayment(provider: string, v: VerifiedPayment) {
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, v.orderId)).for('update')
    if (!o) throw notFound('Order')
    const [p] = await tx.select().from(payments).where(and(eq(payments.provider, provider), eq(payments.reference, v.reference), eq(payments.orderId, o.id)))
    if (!p) throw notFound('Payment')
    if (p.status === 'confirmed') return // webhooks are delivered more than once
    if (v.status === 'confirmed' && v.amountPaise !== toPaise(o.total)) throw badRequest('Payment amount does not match the order')
    await tx.update(payments).set({ status: v.status, confirmedAt: new Date() }).where(eq(payments.id, p.id))
    if (v.status === 'confirmed') await tx.update(orders).set({ paymentStatus: 'paid' }).where(eq(orders.id, o.id))
  })
}
const lockOrder = async (tx: Tx, id: string) => {
  const [o] = await tx.select().from(orders).where(eq(orders.id, id)).for('update')
  if (!o) throw notFound('Order')
  return o
}
export async function changeStatus(id: string, to: OrderStatus, actorId: string, o: { note?: string; trackingInfo?: string; ownerId?: string } = {}) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, id)
    if (o.ownerId) {
      if (order.userId !== o.ownerId) throw notFound('Order')
      if (to !== 'cancelled' || !['pending', 'confirmed'].includes(order.status)) throw conflict('This order can no longer be cancelled online. Please contact the showroom.')
    }
    if (!ORDER_TRANSITIONS[order.status].includes(to)) throw conflict(`An order that is ${order.status} cannot become ${to}`)
    if (to === 'dispatched') {
      if (order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') throw conflict('Confirm the payment before dispatching this order')
      await dispatchOrder(tx, id, actorId)
    }
    if (to === 'cancelled') {
      await releaseOrder(tx, id, actorId)
      await tx.update(payments).set({ status: 'failed' }).where(and(eq(payments.orderId, id), eq(payments.status, 'pending')))
    }
    await tx.update(orders).set({ status: to, ...(o.trackingInfo && { trackingInfo: o.trackingInfo }) }).where(eq(orders.id, id))
    await tx.insert(orderEvents).values({ orderId: id, status: to, note: o.note, actorId })
  })
}
export async function confirmPayment(id: string, actorId: string, reference?: string) {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, id)
    if (o.paymentMethod === 'online') throw conflict('Online payments are confirmed by the payment gateway')
    if (o.paymentStatus !== 'unpaid') throw conflict('This order is already paid')
    if (o.status === 'cancelled') throw conflict('This order is cancelled')
    await tx.update(payments).set({ status: 'confirmed', confirmedBy: actorId, confirmedAt: new Date(), reference: reference || null }).where(and(eq(payments.orderId, id), eq(payments.status, 'pending')))
    await tx.update(orders).set({ paymentStatus: 'paid' }).where(eq(orders.id, id))
    await tx.insert(orderEvents).values({ orderId: id, status: 'payment_confirmed', note: reference ? `Reference ${reference}` : null, actorId })
  })
}
/** Records a refund already made outside the system. It moves no money. */
export async function recordRefund(id: string, actorId: string, note: string) {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, id)
    if (o.paymentStatus !== 'paid') throw conflict('Only a paid order can be marked as refunded')
    await tx.update(orders).set({ paymentStatus: 'refunded' }).where(eq(orders.id, id))
    await tx.update(payments).set({ status: 'refunded' }).where(and(eq(payments.orderId, id), eq(payments.status, 'confirmed')))
    await tx.insert(orderEvents).values({ orderId: id, status: 'refund_recorded', note, actorId })
  })
}
export async function listOrders(q: PageQuery & { status?: OrderStatus; userId?: string }) {
  const where = and(q.status && eq(orders.status, q.status), q.userId ? eq(orders.userId, q.userId) : undefined,
    q.q ? or(ilike(orders.number, like(q.q)), ilike(orders.customerName, like(q.q)), ilike(orders.customerPhone, like(q.q))) : undefined)
  const [items, total] = await Promise.all([
    db.select({ id: orders.id, number: orders.number, status: orders.status, paymentStatus: orders.paymentStatus, paymentMethod: orders.paymentMethod, total: orders.total, customerName: orders.customerName, customerPhone: orders.customerPhone, createdAt: orders.createdAt, itemCount: sql<number>`(select count(*)::int from order_items oi where oi.order_id = orders.id)` })
      .from(orders).where(where).orderBy(desc(orders.createdAt), orders.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.$count(orders, where)])
  return paged(items, total, q)
}
export async function getOrder(id: string, userId?: string) {
  const [o] = await db.select().from(orders).where(and(eq(orders.id, id), userId ? eq(orders.userId, userId) : undefined))
  if (!o) throw notFound('Order')
  const [items, events, pays, rets] = await Promise.all([
    db.select({ item: orderItems, slabNumber: inventorySlabs.slabNumber, slug: sql<string>`(select p.slug from products p join product_variants v on v.product_id = p.id where v.id = ${orderItems.variantId})`, image: sql<string | null>`(select m.secure_url from media_assets m join product_images pi on pi.asset_id = m.id join product_variants v on v.product_id = pi.product_id where v.id = ${orderItems.variantId} order by pi.sort_order limit 1)` })
      .from(orderItems).leftJoin(inventorySlabs, eq(inventorySlabs.id, orderItems.slabId)).where(eq(orderItems.orderId, id)),
    db.select({ status: orderEvents.status, note: orderEvents.note, createdAt: orderEvents.createdAt }).from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(asc(orderEvents.createdAt)),
    db.select().from(payments).where(eq(payments.orderId, id)).orderBy(asc(payments.createdAt)),
    db.select().from(returns).where(eq(returns.orderId, id)).orderBy(desc(returns.createdAt)),
  ])
  const rItems = rets.length ? await db.select().from(returnItems).where(inArray(returnItems.returnId, rets.map((r) => r.id))) : []
  const { idempotencyKey: _, ...order } = o
  return {
    ...order, items: items.map((i) => ({ ...i.item, slabNumber: i.slabNumber, slug: i.slug, image: i.image })), events,
    payments: pays.map((p) => ({ id: p.id, method: p.method, amount: p.amount, status: p.status, reference: p.reference, createdAt: p.createdAt })),
    returns: rets.map((r) => ({ ...r, items: rItems.filter((x) => x.returnId === r.id) })),
  }
}
export async function requestReturn(orderId: string, actorId: string, input: { reason: string; items: { orderItemId: string; quantity: number }[] }, ownerId?: string) {
  return db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId)
    if (ownerId && o.userId !== ownerId) throw notFound('Order')
    if (o.status !== 'delivered') throw conflict('Only delivered orders can be returned')
    const bought = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId))
    const prior = await tx.select({ id: returnItems.orderItemId, q: sql<number>`sum(${returnItems.quantity})::float8` }).from(returnItems).innerJoin(returns, eq(returns.id, returnItems.returnId))
      .where(and(eq(returns.orderId, orderId), ne(returns.status, 'rejected'))).groupBy(returnItems.orderItemId)
    if (new Set(input.items.map((i) => i.orderItemId)).size !== input.items.length) throw badRequest('Each item can be listed once')
    for (const i of input.items) {
      const b = bought.find((x) => x.id === i.orderItemId)
      if (!b) throw badRequest('That item is not part of this order')
      const left = b.quantity - (prior.find((x) => x.id === b.id)?.q ?? 0)
      if (i.quantity > left) throw conflict(`Only ${left} of ${b.productName} can still be returned`)
    }
    const [r] = await tx.insert(returns).values({ number: await nextNumber(tx, 'RT'), orderId, reason: input.reason, createdBy: actorId }).returning()
    await tx.insert(returnItems).values(input.items.map((i) => ({ ...i, returnId: r!.id })))
    await tx.insert(orderEvents).values({ orderId, status: 'return_requested', note: `${r!.number}: ${input.reason}`, actorId })
    return r!
  })
}
export type Inspection = { returnItemId: string; restockedQty: number; damagedQty: number }
/** Stock only comes back when an approved return has been inspected. */
export async function resolveReturn(id: string, actorId: string, i: { status: 'approved' | 'rejected' | 'completed'; note?: string; warehouseId?: string; inspections?: Inspection[] }) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(returns).where(eq(returns.id, id)).for('update')
    if (!r) throw notFound('Return')
    const allowed = { requested: ['approved', 'rejected'], approved: ['completed', 'rejected'], rejected: [], completed: [] }[r.status] as string[]
    if (!allowed.includes(i.status)) throw conflict(`A return that is ${r.status} cannot become ${i.status}`)
    if (i.status === 'completed') {
      if (!i.warehouseId) throw badRequest('Choose the godown that received the goods')
      const items = await tx.select({ ri: returnItems, oi: orderItems }).from(returnItems).innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId)).where(eq(returnItems.returnId, id)).orderBy(asc(orderItems.variantId))
      for (const { ri, oi } of items) {
        const x = i.inspections?.find((n) => n.returnItemId === ri.id)
        if (!x || Math.abs(x.restockedQty + x.damagedQty - ri.quantity) > 1e-6) throw badRequest(`Account for all ${ri.quantity} of ${oi.productName} as restocked or damaged`)
        const m = { variantId: oi.variantId, warehouseId: i.warehouseId, slabId: oi.slabId, referenceType: 'return', referenceId: id, actorId }
        if (x.restockedQty > 0) await applyMovement(tx, { ...m, type: 'return_restock', onHand: x.restockedQty })
        if (x.damagedQty > 0) await applyMovement(tx, { ...m, type: 'return_damaged', damaged: x.damagedQty })
        if (oi.slabId) await tx.update(inventorySlabs).set({ status: x.restockedQty > 0 ? 'available' : 'damaged', warehouseId: i.warehouseId }).where(eq(inventorySlabs.id, oi.slabId))
        await tx.update(returnItems).set({ restockedQty: x.restockedQty, damagedQty: x.damagedQty, warehouseId: i.warehouseId }).where(eq(returnItems.id, ri.id))
      }
    }
    await tx.update(returns).set({ status: i.status, resolutionNote: i.note }).where(eq(returns.id, id))
    await tx.insert(orderEvents).values({ orderId: r.orderId, status: `return_${i.status}`, note: i.note ?? `${r.number} ${humanize(i.status).toLowerCase()}`, actorId })
  })
}
