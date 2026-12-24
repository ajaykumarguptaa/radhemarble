/** Sales made in person. Stock leaves the godown when the sale is saved, through the same ledger as online orders. */
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm'
import { computeLines, computeTotals, fromPaise, gstState, toPaise, type PaidBy } from '@showroom/shared'
import { db, schema, type Tx } from '../../db/client.ts'
import { AppError, badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, nextNumber, paged, today, type PageQuery } from '../../utils/misc.ts'
import { accountFor, collect, owedBy, postEntry, SALE_DUE as dueSql, trimWaiver } from '../dues/dues.service.ts'
import { trackedVariant, whole } from '../inventory/inventory.service.ts'
import { applyMovement } from '../inventory/ledger.ts'
import { gstOf } from './gst.service.ts'
import { getSettings } from '../settings/settings.service.ts'

const { productVariants, sales, saleItems, salePayments, saleReturns, saleReturnItems, inventorySlabs, products, warehouses, users, documentCounters } = schema
export type SaleInput = {
  idempotencyKey: string; soldOn: string; customerName: string; customerPhone?: string | null; customerGstin?: string | null; customerAddress?: string | null; /** State code. Left out, it follows the customer's GSTIN, then the shop. */ placeOfSupply?: string | null; notes?: string | null
  /** When the balance should be paid. */ dueOn?: string | null
  discount: string; delivery: string; items: { variantId: string; slabId?: string | null; warehouseId: string; quantity: number; unitPrice: string; taxRate: number }[]
  payment?: { amount: string; method: PaidBy; reference?: string | null } | null
}
export { today }
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** INV-26-27-0001: consecutive within the April to March financial year. */
async function billNumber(tx: Tx, soldOn: string) {
  const [y, m] = soldOn.split('-').map(Number) as [number, number], start = m >= 4 ? y : y - 1
  const key = `INV-${String(start).slice(2)}-${String(start + 1).slice(2)}`
  const [c] = await tx.insert(documentCounters).values({ key, value: 1 }).onConflictDoUpdate({ target: documentCounters.key, set: { value: sql`${documentCounters.value} + 1` } }).returning()
  return `${key}-${String(c!.value).padStart(4, '0')}`
}
/** What the customer still owes. Negative means we owe them. */
const duePaise = (s: typeof sales.$inferSelect) => (s.status === 'cancelled' ? 0 : toPaise(s.total) - toPaise(s.returnedTotal)) - toPaise(s.paidTotal) - toPaise(s.writtenOff)

export async function createSale(i: SaleInput, actorId: string) {
  if (i.soldOn > today()) throw badRequest('The sale date cannot be in the future')
  if (i.dueOn && i.dueOn < i.soldOn) throw badRequest('The payment date cannot be before the sale')
  const { checkout, business } = await getSettings(), inclusive = checkout.pricesIncludeTax, home = gstState(business.gstin)
  const place = home && (i.placeOfSupply ?? gstState(i.customerGstin) ?? home), splitTax = !!home && place === home
  return db.transaction(async (tx) => {
    // Two clicks with the same key queue here, and the second gets the first sale back.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${i.idempotencyKey}, 0))`)
    const [repeat] = await tx.select({ id: sales.id, number: sales.number, total: sales.total }).from(sales).where(eq(sales.idempotencyKey, i.idempotencyKey))
    if (repeat) return repeat
    const key = (x: SaleInput['items'][number]) => x.variantId + x.warehouseId + (x.slabId ?? '')
    if (new Set(i.items.map(key)).size !== i.items.length) throw badRequest('Each item can be listed once per godown')
    const items = [...i.items].sort((a, b) => key(a).localeCompare(key(b)))
    const calc = items.map((x) => ({ unitPaise: toPaise(x.unitPrice), quantity: x.quantity, taxRate: x.taxRate })), discountPaise = toPaise(i.discount)
    const t = computeTotals(calc, { discountPaise, deliveryPaise: toPaise(i.delivery), pricesIncludeTax: inclusive, splitTax }), lines = computeLines(calc, { discountPaise, pricesIncludeTax: inclusive, splitTax })
    if (discountPaise > t.subtotal) throw badRequest('The discount is more than the goods are worth')
    const paid = toPaise(i.payment?.amount ?? 0)
    if (paid > t.total) throw badRequest('The payment is more than the bill')
    const [sale] = await tx.insert(sales).values({
      accountId: await accountFor(tx, { name: i.customerName, phone: i.customerPhone, address: i.customerAddress }), number: await billNumber(tx, i.soldOn), soldOn: i.soldOn, dueOn: i.dueOn, customerName: i.customerName, customerPhone: i.customerPhone, customerGstin: i.customerGstin, customerAddress: i.customerAddress, sellerGstin: home && business.gstin.trim().toUpperCase(), placeOfSupply: place, notes: i.notes,
      subtotal: fromPaise(t.subtotal), discount: fromPaise(t.discount), tax: fromPaise(t.tax), delivery: fromPaise(t.delivery), total: fromPaise(t.total), paidTotal: fromPaise(paid), pricesIncludeTax: inclusive, idempotencyKey: i.idempotencyKey, createdBy: actorId,
    }).returning()
    const active = new Set((await tx.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.isActive, true))).map((w) => w.id))
    for (const [n, x] of items.entries()) {
      const { v, slabs } = await trackedVariant(tx, x.variantId), [p] = await tx.select({ name: products.name, hsnCode: products.hsnCode }).from(products).where(eq(products.id, v.productId)), label = `${p!.name} (${v.name})`
      if (!active.has(x.warehouseId)) throw conflict('That godown is not set up for selling')
      whole(v.stockUnit, x.quantity)
      let cost: string | null = null
      if (slabs) {
        if (!x.slabId || x.quantity !== 1) throw badRequest(`${label}: choose the slab`)
        const [s] = await tx.update(inventorySlabs).set({ status: 'sold' }).where(and(eq(inventorySlabs.id, x.slabId), eq(inventorySlabs.variantId, x.variantId), eq(inventorySlabs.warehouseId, x.warehouseId), eq(inventorySlabs.status, 'available'))).returning()
        if (!s) throw conflict(`${label}: that slab is no longer available`, 'slab_unavailable')
        cost = s.purchaseCost
      } else if (x.slabId) throw badRequest(`${label} is not tracked by slab`)
      const row = await applyMovement(tx, { variantId: x.variantId, warehouseId: x.warehouseId, slabId: x.slabId, type: 'sale', onHand: -x.quantity, referenceType: 'sale', referenceId: sale!.id, note: sale!.number, actorId })
        .catch((e) => { throw e instanceof AppError && e.code === 'insufficient_stock' ? conflict(`Not enough ${label} in that godown`, 'insufficient_stock') : e })
      const l = lines[n]!
      await tx.insert(saleItems).values({ saleId: sale!.id, variantId: x.variantId, slabId: x.slabId, warehouseId: x.warehouseId, productName: p!.name, variantName: v.name, sku: v.sku, hsnCode: p!.hsnCode, stockUnit: v.stockUnit, quantity: x.quantity, unitPrice: x.unitPrice, taxRate: x.taxRate, lineTotal: fromPaise(l.amount), tax: fromPaise(l.tax), netTotal: fromPaise(l.net), unitCost: cost ?? row.avgCost })
    }
    if (paid > 0) await tx.insert(salePayments).values({ saleId: sale!.id, kind: 'payment', amount: fromPaise(paid), method: i.payment!.method, reference: i.payment!.reference, createdBy: actorId })
    return { id: sale!.id, number: sale!.number, total: sale!.total }
  })
}
const lockSale = async (tx: Tx, id: string) => {
  const [s] = await tx.select().from(sales).where(eq(sales.id, id)).for('update')
  if (!s) throw notFound('Sale')
  return s
}
/** Records money that already changed hands. It moves no money. */
export async function addPayment(id: string, i: { kind: 'payment' | 'refund'; amount: string; method: PaidBy; reference?: string | null }, actorId: string) {
  if (i.kind === 'payment') {
    const [s] = await db.select({ accountId: sales.accountId }).from(sales).where(eq(sales.id, id))
    if (!s) throw notFound('Sale')
    await collect(s.accountId, { ...i, saleId: id, receivedOn: today(), idempotencyKey: crypto.randomUUID() }, actorId)
    return
  }
  await db.transaction(async (tx) => {
    const s = await lockSale(tx, id), limit = -duePaise(s), paise = toPaise(i.amount)
    if (limit <= 0) throw conflict('No refund is due on this sale')
    if (paise > limit) throw badRequest(`Only ${fromPaise(limit)} is due`)
    await postEntry(tx, { id, kind: 'bill' }, { kind: 'refund', paise, method: i.method, reference: i.reference, actorId })
  })
}
type Item = typeof saleItems.$inferSelect
async function takeBack(tx: Tx, it: Item, quantity: number, warehouseId: string, condition: 'good' | 'damaged', ref: { referenceType: string; referenceId: string; note: string; actorId: string }) {
  const good = condition === 'good'
  await applyMovement(tx, { ...ref, variantId: it.variantId, warehouseId, slabId: it.slabId, type: good ? 'return_restock' : 'return_damaged', ...(good ? { onHand: quantity, unitCost: it.unitCost } : { damaged: quantity }) })
  if (it.slabId) await tx.update(inventorySlabs).set({ status: good ? 'available' : 'damaged', warehouseId }).where(eq(inventorySlabs.id, it.slabId))
  await tx.update(saleItems).set({ returnedQty: r3(it.returnedQty + quantity) }).where(eq(saleItems.id, it.id))
}
const itemsOf = (tx: Tx, id: string) => tx.select().from(saleItems).where(eq(saleItems.saleId, id)).orderBy(asc(saleItems.variantId), asc(saleItems.warehouseId))
export async function returnGoods(id: string, i: { reason: string; items: { saleItemId: string; quantity: number; warehouseId: string; condition: 'good' | 'damaged' }[] }, actorId: string) {
  return db.transaction(async (tx) => {
    const s = await lockSale(tx, id)
    if (s.status === 'cancelled') throw conflict('This sale is cancelled')
    if (new Set(i.items.map((x) => x.saleItemId)).size !== i.items.length) throw badRequest('Each item can be listed once')
    const all = await itemsOf(tx, id)
    if (i.items.some((x) => !all.some((a) => a.id === x.saleItemId))) throw badRequest('That item is not part of this sale')
    const [ret] = await tx.insert(saleReturns).values({ number: await nextNumber(tx, 'SR'), saleId: id, amount: '0', reason: i.reason, createdBy: actorId }).returning()
    let amount = 0
    for (const it of all) {
      const x = i.items.find((n) => n.saleItemId === it.id)
      if (!x) continue
      whole(it.stockUnit, x.quantity)
      const left = r3(it.quantity - it.returnedQty), net = toPaise(it.netTotal), tax = toPaise(it.tax), upTo = (q: number) => Math.round((net * q) / it.quantity)
      // An even tax is two equal halves, CGST and SGST, and stays that way on the credit note.
      const taxUpTo = (q: number) => (tax % 2 ? Math.round((tax * q) / it.quantity) : 2 * Math.round((tax * q) / it.quantity / 2)), now = r3(it.returnedQty + x.quantity)
      if (x.quantity > left) throw conflict(`Only ${left} of ${it.productName} can still be returned`)
      // Rounded from the running total, so several part returns add up to exactly the line.
      const back = upTo(now) - upTo(it.returnedQty)
      amount += back
      await takeBack(tx, it, x.quantity, x.warehouseId, x.condition, { referenceType: 'sale_return', referenceId: ret!.id, note: `${ret!.number}, ${s.number}`, actorId })
      await tx.insert(saleReturnItems).values({ saleReturnId: ret!.id, saleItemId: it.id, warehouseId: x.warehouseId, quantity: x.quantity, condition: x.condition, netTotal: fromPaise(back), tax: fromPaise(taxUpTo(now) - taxUpTo(it.returnedQty)) })
    }
    await tx.update(saleReturns).set({ amount: fromPaise(amount) }).where(eq(saleReturns.id, ret!.id))
    await tx.update(sales).set({ returnedTotal: fromPaise(toPaise(s.returnedTotal) + amount) }).where(eq(sales.id, id))
    await trimWaiver(tx, id, actorId)
    return { id: ret!.id, number: ret!.number, amount: fromPaise(amount) }
  })
}
/** For a bill entered by mistake: everything goes back where it came from. The bill number stays used. */
export async function cancelSale(id: string, reason: string, actorId: string) {
  return db.transaction(async (tx) => {
    const s = await lockSale(tx, id)
    if (s.status === 'cancelled') throw conflict('This sale is already cancelled')
    const items = await itemsOf(tx, id)
    if (items.some((x) => x.returnedQty > 0)) throw conflict('Some goods were already returned. Record a return for the rest instead.')
    for (const it of items) await takeBack(tx, it, it.quantity, it.warehouseId, 'good', { referenceType: 'sale', referenceId: id, note: `${s.number} cancelled`, actorId })
    await tx.update(sales).set({ status: 'cancelled', cancelReason: reason }).where(eq(sales.id, id))
    await trimWaiver(tx, id, actorId)
    return s
  })
}
export async function listSales(q: PageQuery & { from?: string; to?: string; warehouseId?: string; show?: 'due' | 'refund' | 'cancelled' }) {
  const conds: (SQL | undefined)[] = [
    q.from ? sql`${sales.soldOn} >= ${q.from}` : undefined, q.to ? sql`${sales.soldOn} <= ${q.to}` : undefined,
    q.show === 'due' ? sql`${dueSql} > 0` : q.show === 'refund' ? sql`${dueSql} < 0` : q.show === 'cancelled' ? eq(sales.status, 'cancelled') : undefined,
    q.warehouseId ? sql`exists (select 1 from sale_items si where si.sale_id = sales.id and si.warehouse_id = ${q.warehouseId})` : undefined,
    q.q ? sql`concat_ws(' ', ${sales.number}, ${sales.customerName}, ${sales.customerPhone}) ilike ${like(q.q)}` : undefined]
  const where = and(...conds)
  const [items, sum] = await Promise.all([
    db.select({ id: sales.id, number: sales.number, soldOn: sales.soldOn, status: sales.status, customerName: sales.customerName, customerPhone: sales.customerPhone, total: sales.total, returnedTotal: sales.returnedTotal, accountId: sales.accountId, due: sql<string>`${dueSql}`,
      godowns: sql<string>`(select string_agg(distinct w.name, ', ') from sale_items si join warehouses w on w.id = si.warehouse_id where si.sale_id = sales.id)`, itemCount: sql<number>`(select count(*)::int from sale_items si where si.sale_id = sales.id)` })
      .from(sales).where(where).orderBy(desc(sales.soldOn), desc(sales.createdAt), sales.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${sales.total} - ${sales.returnedTotal}) filter (where ${sales.status} = 'completed'), 0)::numeric(16,2)`, received: sql<string>`coalesce(sum(${sales.paidTotal}), 0)::numeric(16,2)`, due: sql<string>`coalesce(sum(${dueSql}) filter (where ${dueSql} > 0), 0)::numeric(16,2)` }).from(sales).where(where)])
  const { n, ...totals } = sum[0]!
  return { ...paged(items, n, q), totals }
}
export async function getSale(id: string, showCost = false) {
  const [s] = await db.select({ s: sales, due: sql<string>`${dueSql}`, by: users.name }).from(sales).leftJoin(users, eq(users.id, sales.createdBy)).where(eq(sales.id, id))
  if (!s) throw notFound('Sale')
  const [items, payments, returns, returned] = await Promise.all([
    db.select({ i: saleItems, productId: products.id, productHsn: products.hsnCode, warehouse: warehouses.name, slabNumber: inventorySlabs.slabNumber }).from(saleItems).innerJoin(productVariants, eq(productVariants.id, saleItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).innerJoin(warehouses, eq(warehouses.id, saleItems.warehouseId)).leftJoin(inventorySlabs, eq(inventorySlabs.id, saleItems.slabId)).where(eq(saleItems.saleId, id)).orderBy(saleItems.productName, saleItems.sku),
    db.select().from(salePayments).where(eq(salePayments.saleId, id)).orderBy(asc(salePayments.createdAt)),
    db.select().from(saleReturns).where(eq(saleReturns.saleId, id)).orderBy(desc(saleReturns.createdAt)),
    db.select({ r: saleReturnItems, warehouse: warehouses.name }).from(saleReturnItems).innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.saleReturnId)).innerJoin(warehouses, eq(warehouses.id, saleReturnItems.warehouseId)).where(eq(saleReturns.saleId, id))])
  const { idempotencyKey: _, ...sale } = s.s
  const kept = (i: Item) => (i.quantity - i.returnedQty) / i.quantity
  // A code added to the product later fills the gap on earlier bills. One already printed never changes.
  const hsn = (x: (typeof items)[number]) => x.i.hsnCode ?? x.productHsn
  return {
    ...sale, due: s.due, recordedBy: s.by, gst: gstOf(sale, items.map((x) => ({ ...x.i, hsnCode: hsn(x) }))),
    items: items.map((x) => { const { unitCost, ...i } = x.i; return { ...i, productId: x.productId, hsnCode: hsn(x), warehouse: x.warehouse, slabNumber: x.slabNumber, ...(showCost && { unitCost }) } }), payments,
    returns: returns.map((r) => {
      const back = returned.filter((x) => x.r.saleReturnId === r.id).map((x) => ({ ...x.r, warehouse: x.warehouse }))
      return { ...r, items: back, gst: gstOf(sale, back.map((b) => { const x = items.find((n) => n.i.id === b.saleItemId)!; return { hsnCode: hsn(x), taxRate: x.i.taxRate, netTotal: b.netTotal, tax: b.tax } })) }
    }),
    ...(showCost && sale.status === 'completed' && { profit: items.reduce((a, { i }) => a + (Number(i.netTotal) - Number(i.tax)) * kept(i) - Number(i.unitCost) * (i.quantity - i.returnedQty), 0).toFixed(2) }),
  }
}
/** People who bought before, so staff do not type them again, with what they still owe. */
export async function pastCustomers(q: string) {
  const rows = (await db.execute<{ id: string }>(sql`select a.id, a.name as "customerName", a.phone as "customerPhone", s.customer_gstin as "customerGstin", coalesce(s.customer_address, a.address) as "customerAddress"
    from customer_accounts a left join lateral (select customer_gstin, customer_address from sales where account_id = a.id order by created_at desc limit 1) s on true
    where concat_ws(' ', a.name, a.phone, a.phone_key) ilike ${like(q)} order by a.name, a.id limit 6`)).rows, owed = await owedBy(rows.map((r) => r.id))
  return rows.map((r) => ({ ...r, due: owed.get(r.id) ?? null }))
}
