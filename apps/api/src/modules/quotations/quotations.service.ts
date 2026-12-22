import { and, asc, desc, eq, ilike, inArray, or } from 'drizzle-orm'
import { QUOTE_TRANSITIONS, computeTotals, fromPaise, stockUnitPricePaise, toPaise, type QuoteStatus } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import type { AddressSnapshot } from '../../db/schema/sales.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, nextNumber, paged, type PageQuery } from '../../utils/misc.ts'
import { insertOrder } from '../orders/orders.service.ts'
import { getSettings } from '../settings/settings.service.ts'

const { quotations, quotationItems, quotationEvents, quotationAttachments, productVariants, products, inventorySlabs, mediaAssets, users, orders, payments } = schema
export type QuoteLine = { variantId: string; slabId?: string | null; quantity: number }
export type QuoteRequest = { name: string; email?: string | null; phone: string; city?: string | null; projectDetails: string; items: QuoteLine[] }

async function describeLines(tx: Tx, lines: QuoteLine[]) {
  const vs = await tx.select({ v: productVariants, p: products }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(inArray(productVariants.id, lines.map((l) => l.variantId)))
  const slabIds = lines.flatMap((l) => (l.slabId ? [l.slabId] : []))
  const slabs = slabIds.length ? await tx.select().from(inventorySlabs).where(inArray(inventorySlabs.id, slabIds)) : []
  return lines.map((l) => {
    const hit = vs.find((x) => x.v.id === l.variantId)
    if (!hit || hit.p.status !== 'active' || hit.p.deletedAt) throw badRequest('One of the products is no longer available')
    const slab = l.slabId ? slabs.find((s) => s.id === l.slabId && s.variantId === l.variantId) : undefined
    if (l.slabId && !slab) throw badRequest('That slab does not belong to this product')
    const paise = slab ? toPaise(slab.sellingPrice) : stockUnitPricePaise(hit.v)
    return { variantId: l.variantId, slabId: slab?.id ?? null, quantity: slab ? 1 : l.quantity, unitPrice: paise === null ? null : fromPaise(paise), taxRate: hit.p.taxRate, description: `${hit.p.name}, ${hit.v.name}${slab ? `, slab ${slab.slabNumber}` : ''}` }
  })
}
const totals = (items: { unitPrice: string | null; quantity: number; taxRate: number }[], o: { discount: string; delivery: string }, inclusive: boolean) => {
  const t = computeTotals(items.map((i) => ({ unitPaise: toPaise(i.unitPrice ?? 0), quantity: i.quantity, taxRate: i.taxRate })), { discountPaise: toPaise(o.discount), deliveryPaise: toPaise(o.delivery), pricesIncludeTax: inclusive })
  return { subtotal: fromPaise(t.subtotal), discount: fromPaise(t.discount), tax: fromPaise(t.tax), delivery: fromPaise(t.delivery), total: fromPaise(t.total) }
}
export async function requestQuotation(input: QuoteRequest, userId: string | undefined, assetIds: string[]) {
  const s = await getSettings()
  return db.transaction(async (tx) => {
    const items = input.items.length ? await describeLines(tx, input.items) : []
    const [q] = await tx.insert(quotations).values({
      number: await nextNumber(tx, 'QT'), userId, customerName: input.name, customerEmail: input.email, customerPhone: input.phone, city: input.city, projectDetails: input.projectDetails,
      terms: s.quotation.defaultTerms, ...totals(items, { discount: '0', delivery: '0' }, s.checkout.pricesIncludeTax),
    }).returning()
    if (items.length) await tx.insert(quotationItems).values(items.map((i) => ({ ...i, quotationId: q!.id })))
    if (assetIds.length) await tx.insert(quotationAttachments).values(assetIds.map((assetId) => ({ assetId, quotationId: q!.id })))
    await tx.insert(quotationEvents).values({ quotationId: q!.id, status: 'requested', actorId: userId })
    return { id: q!.id, number: q!.number }
  })
}
const lock = async (tx: Tx, id: string) => {
  const [q] = await tx.select().from(quotations).where(eq(quotations.id, id)).for('update')
  if (!q) throw notFound('Quotation')
  return q
}
export type QuoteEdit = { items: (QuoteLine & { unitPrice: string | null; taxRate: number })[]; discount: string; delivery: string; terms: string; validUntil: Date | null; assignedTo: string | null }
export async function editQuotation(id: string, e: QuoteEdit, actorId: string) {
  const s = await getSettings()
  await db.transaction(async (tx) => {
    const q = await lock(tx, id)
    if (!['requested', 'in_review'].includes(q.status)) throw conflict('Move the quotation back to review before editing it')
    const described = e.items.length ? await describeLines(tx, e.items) : []
    const items = described.map((d, i) => ({ ...d, unitPrice: e.items[i]!.unitPrice, taxRate: e.items[i]!.taxRate }))
    await tx.delete(quotationItems).where(eq(quotationItems.quotationId, id))
    if (items.length) await tx.insert(quotationItems).values(items.map((i) => ({ ...i, quotationId: id })))
    await tx.update(quotations).set({ ...totals(items, e, s.checkout.pricesIncludeTax), terms: e.terms, validUntil: e.validUntil, assignedTo: e.assignedTo, status: 'in_review' }).where(eq(quotations.id, id))
    if (q.status === 'requested') await tx.insert(quotationEvents).values({ quotationId: id, status: 'in_review', actorId })
  })
}
export async function changeQuoteStatus(id: string, to: QuoteStatus, actorId: string, note?: string, ownerId?: string) {
  const s = await getSettings()
  await db.transaction(async (tx) => {
    const q = await lock(tx, id)
    if (ownerId && (q.userId !== ownerId || q.status !== 'sent' || !['approved', 'rejected'].includes(to))) throw notFound('Quotation')
    if (to === 'converted' || !QUOTE_TRANSITIONS[q.status].includes(to)) throw conflict(`A quotation that is ${q.status.replace('_', ' ')} cannot become ${to.replace('_', ' ')}`)
    let validUntil = q.validUntil
    if (to === 'sent') {
      const items = await tx.select().from(quotationItems).where(eq(quotationItems.quotationId, id))
      if (!items.length || items.some((i) => i.unitPrice === null)) throw conflict('Add items and price every line before sending')
      validUntil ??= new Date(Date.now() + s.quotation.validityDays * 864e5)
    }
    if (to === 'approved' && q.validUntil && q.validUntil < new Date()) throw conflict('This quotation has expired')
    await tx.update(quotations).set({ status: to, validUntil }).where(eq(quotations.id, id))
    await tx.insert(quotationEvents).values({ quotationId: id, status: to, note, actorId })
  })
}
export async function convertToOrder(id: string, actorId: string, i: { shippingAddress: AddressSnapshot; paymentMethod: 'cod' | 'manual' }) {
  return db.transaction(async (tx) => {
    const q = await lock(tx, id)
    if (q.status !== 'approved') throw conflict('Only an approved quotation can become an order')
    const items = await tx.select({ qi: quotationItems, v: productVariants, p: products }).from(quotationItems).innerJoin(productVariants, eq(productVariants.id, quotationItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).where(eq(quotationItems.quotationId, id))
    const order = await insertOrder(tx, {
      userId: q.userId, quotationId: id, customerName: q.customerName, customerEmail: q.customerEmail, customerPhone: q.customerPhone, status: 'confirmed', paymentMethod: i.paymentMethod,
      subtotal: q.subtotal, discount: q.discount, tax: q.tax, delivery: q.delivery, total: q.total, shippingAddress: i.shippingAddress, billingAddress: i.shippingAddress,
    }, items.map(({ qi, v, p }) => ({ variantId: v.id, slabId: qi.slabId, productName: p.name, variantName: v.name, sku: v.sku, stockUnit: v.stockUnit, quantity: qi.quantity, unitPaise: toPaise(qi.unitPrice!), taxRate: qi.taxRate })), actorId, `Created from ${q.number}`)
    await tx.insert(payments).values({ orderId: order.id, provider: i.paymentMethod, method: i.paymentMethod, amount: order.total })
    await tx.update(quotations).set({ status: 'converted' }).where(eq(quotations.id, id))
    await tx.insert(quotationEvents).values({ quotationId: id, status: 'converted', note: order.number, actorId })
    return { id: order.id, number: order.number }
  })
}
export async function listQuotations(q: PageQuery & { status?: QuoteStatus; userId?: string }) {
  const where = and(q.status && eq(quotations.status, q.status), q.userId ? eq(quotations.userId, q.userId) : undefined, q.q ? or(ilike(quotations.number, like(q.q)), ilike(quotations.customerName, like(q.q)), ilike(quotations.customerPhone, like(q.q))) : undefined)
  const [items, total] = await Promise.all([
    db.select({ id: quotations.id, number: quotations.number, status: quotations.status, total: quotations.total, customerName: quotations.customerName, customerPhone: quotations.customerPhone, createdAt: quotations.createdAt, validUntil: quotations.validUntil, assignee: users.name })
      .from(quotations).leftJoin(users, eq(users.id, quotations.assignedTo)).where(where).orderBy(desc(quotations.createdAt), quotations.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.$count(quotations, where)])
  return paged(items, total, q)
}
export async function getQuotation(id: string, userId?: string) {
  const [q] = await db.select().from(quotations).where(and(eq(quotations.id, id), userId ? eq(quotations.userId, userId) : undefined))
  if (!q) throw notFound('Quotation')
  const [items, events, attachments, order] = await Promise.all([
    db.select({ id: quotationItems.id, variantId: quotationItems.variantId, slabId: quotationItems.slabId, description: quotationItems.description, quantity: quotationItems.quantity, unitPrice: quotationItems.unitPrice, taxRate: quotationItems.taxRate, stockUnit: productVariants.stockUnit })
      .from(quotationItems).innerJoin(productVariants, eq(productVariants.id, quotationItems.variantId)).where(eq(quotationItems.quotationId, id)),
    db.select().from(quotationEvents).where(eq(quotationEvents.quotationId, id)).orderBy(asc(quotationEvents.createdAt)),
    db.select({ id: mediaAssets.id, url: mediaAssets.secureUrl }).from(quotationAttachments).innerJoin(mediaAssets, eq(mediaAssets.id, quotationAttachments.assetId)).where(eq(quotationAttachments.quotationId, id)),
    db.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.quotationId, id)),
  ])
  // Draft prices stay internal until the quotation has been sent.
  const hide = userId && ['requested', 'in_review'].includes(q.status)
  return { ...q, ...(hide && { subtotal: '0', discount: '0', tax: '0', delivery: '0', total: '0', assignedTo: null }), pricesVisible: !hide, items: hide ? items.map((i) => ({ ...i, unitPrice: null })) : items, events: userId ? events.map((e) => ({ ...e, actorId: null })) : events, attachments, order: order[0] ?? null }
}
