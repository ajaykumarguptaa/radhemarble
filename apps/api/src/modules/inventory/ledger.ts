/**
 * The only code that writes `inventory` and `stock_movements`.
 *
 * Every change is one conditional UPDATE plus one movement row in the caller's
 * transaction. The UPDATE takes the row lock and re-checks availability after any
 * concurrent writer commits, so two buyers can never both get the last unit.
 */
import { and, asc, eq, sql } from 'drizzle-orm'
import type { MovementType } from '@showroom/shared'
import { schema, type Tx } from '../../db/client.ts'
import { conflict } from '../../utils/errors.ts'

const { inventory, stockMovements, stockReservations, inventorySlabs, inventoryBatches, warehouses } = schema

export type Move = {
  variantId: string; warehouseId: string; type: MovementType
  onHand?: number; reserved?: number; damaged?: number
  batchId?: string | null; slabId?: string | null; unitCost?: string | null
  referenceType?: string; referenceId?: string; note?: string | null; imageId?: string | null; actorId?: string | null
}

export async function applyMovement(tx: Tx, m: Move) {
  const dOn = m.onHand ?? 0, dRes = m.reserved ?? 0, dDam = m.damaged ?? 0
  await tx.insert(inventory).values({ variantId: m.variantId, warehouseId: m.warehouseId }).onConflictDoNothing()
  const [row] = await tx.update(inventory).set({
    onHand: sql`${inventory.onHand} + ${dOn}::numeric`,
    reserved: sql`${inventory.reserved} + ${dRes}::numeric`,
    damaged: sql`${inventory.damaged} + ${dDam}::numeric`,
    ...(m.unitCost != null && dOn > 0 && {
      avgCost: sql`round((${inventory.avgCost} * ${inventory.onHand} + ${m.unitCost}::numeric * ${dOn}::numeric) / (${inventory.onHand} + ${dOn}::numeric), 2)`,
    }),
  }).where(and(
    eq(inventory.variantId, m.variantId), eq(inventory.warehouseId, m.warehouseId),
    sql`${inventory.onHand} + ${dOn}::numeric >= ${inventory.reserved} + ${dRes}::numeric`,
    sql`${inventory.reserved} + ${dRes}::numeric >= 0`,
    sql`${inventory.damaged} + ${dDam}::numeric >= 0`,
  )).returning()
  if (!row) throw conflict('Not enough stock available for this change', 'insufficient_stock')
  await tx.insert(stockMovements).values({
    variantId: m.variantId, warehouseId: m.warehouseId, batchId: m.batchId, slabId: m.slabId, type: m.type,
    onHandDelta: dOn, reservedDelta: dRes, damagedDelta: dDam,
    onHandAfter: row.onHand, reservedAfter: row.reserved, damagedAfter: row.damaged,
    referenceType: m.referenceType, referenceId: m.referenceId, note: m.note, imageId: m.imageId, actorId: m.actorId,
  })
  return row
}

/** Rack is a label on the balance row, not a movement. */
export async function setRack(tx: Tx, variantId: string, warehouseId: string, rackLocation: string | null) {
  await tx.insert(inventory).values({ variantId, warehouseId, rackLocation }).onConflictDoUpdate({ target: [inventory.variantId, inventory.warehouseId], set: { rackLocation } })
}
export async function upsertBatch(tx: Tx, b: { variantId: string; warehouseId: string; batchNumber: string; qty: number; unitCost?: string | null }) {
  const [row] = await tx.insert(inventoryBatches)
    .values({ variantId: b.variantId, warehouseId: b.warehouseId, batchNumber: b.batchNumber, receivedQty: b.qty, unitCost: b.unitCost })
    .onConflictDoUpdate({
      target: [inventoryBatches.variantId, inventoryBatches.warehouseId, inventoryBatches.batchNumber],
      set: { receivedQty: sql`${inventoryBatches.receivedQty} + excluded.received_qty` },
    }).returning()
  return row!.id
}

type ReserveLine = { orderItemId: string; variantId: string; slabId: string | null; quantity: number; label: string }

/** Reserves every line or throws. Lines are sorted so concurrent orders lock in the same order. */
export async function reserveForOrder(tx: Tx, orderId: string, lines: ReserveLine[], actorId?: string | null) {
  const sorted = [...lines].sort((a, b) => (a.variantId + (a.slabId ?? '')).localeCompare(b.variantId + (b.slabId ?? '')))
  const ref = { referenceType: 'order', referenceId: orderId, actorId }
  for (const line of sorted) {
    const base = { orderId, orderItemId: line.orderItemId, variantId: line.variantId }
    if (line.slabId) {
      const [slab] = await tx.update(inventorySlabs).set({ status: 'reserved' })
        .where(and(eq(inventorySlabs.id, line.slabId), eq(inventorySlabs.status, 'available'))).returning()
      if (!slab) throw conflict(`${line.label} has just been taken by another customer`, 'slab_unavailable')
      await applyMovement(tx, { ...ref, variantId: line.variantId, warehouseId: slab.warehouseId, slabId: slab.id, type: 'reserve', reserved: 1 })
      await tx.insert(stockReservations).values({ ...base, warehouseId: slab.warehouseId, slabId: slab.id, quantity: 1 })
      continue
    }
    const rows = await tx.select({ inv: inventory }).from(inventory).innerJoin(warehouses, eq(warehouses.id, inventory.warehouseId))
      .where(and(eq(inventory.variantId, line.variantId), eq(warehouses.isActive, true))).orderBy(asc(inventory.id)).for('update', { of: inventory })
    // Fullest warehouse first, to split an order across as few locations as possible.
    const stock = rows.map((r) => ({ warehouseId: r.inv.warehouseId, free: r.inv.onHand - r.inv.reserved })).filter((r) => r.free > 0).sort((a, b) => b.free - a.free)
    let left = line.quantity
    for (const s of stock) {
      if (left <= 0) break
      const take = Math.round(Math.min(left, s.free) * 1000) / 1000
      await applyMovement(tx, { ...ref, variantId: line.variantId, warehouseId: s.warehouseId, type: 'reserve', reserved: take })
      await tx.insert(stockReservations).values({ ...base, warehouseId: s.warehouseId, quantity: take })
      left = Math.round((left - take) * 1000) / 1000
    }
    if (left > 0) throw conflict(`Only ${line.quantity - left} of ${line.label} left in stock`, 'insufficient_stock')
  }
}

const activeReservations = (tx: Tx, orderId: string) =>
  tx.select().from(stockReservations).where(and(eq(stockReservations.orderId, orderId), eq(stockReservations.status, 'active')))
    .orderBy(asc(stockReservations.variantId), asc(stockReservations.warehouseId)).for('update')

export async function releaseOrder(tx: Tx, orderId: string, actorId?: string | null) {
  for (const r of await activeReservations(tx, orderId)) {
    await applyMovement(tx, { variantId: r.variantId, warehouseId: r.warehouseId, slabId: r.slabId, type: 'release', reserved: -r.quantity, referenceType: 'order', referenceId: orderId, actorId })
    if (r.slabId) await tx.update(inventorySlabs).set({ status: 'available' }).where(eq(inventorySlabs.id, r.slabId))
    await tx.update(stockReservations).set({ status: 'released' }).where(eq(stockReservations.id, r.id))
  }
}
export async function dispatchOrder(tx: Tx, orderId: string, actorId?: string | null) {
  const held = await activeReservations(tx, orderId)
  if (!held.length) throw conflict('This order has no reserved stock to dispatch')
  for (const r of held) {
    await applyMovement(tx, { variantId: r.variantId, warehouseId: r.warehouseId, slabId: r.slabId, type: 'dispatch', onHand: -r.quantity, reserved: -r.quantity, referenceType: 'order', referenceId: orderId, actorId })
    if (r.slabId) await tx.update(inventorySlabs).set({ status: 'sold' }).where(eq(inventorySlabs.id, r.slabId))
    await tx.update(stockReservations).set({ status: 'fulfilled' }).where(eq(stockReservations.id, r.id))
  }
}
/** Balances that no longer equal the sum of their movements. Should always be empty. */
export async function findDrift(tx: Pick<Tx, 'execute'>) {
  const { rows } = await tx.execute(sql`
    select i.variant_id, i.warehouse_id, i.on_hand, coalesce(sum(m.on_hand_delta), 0) as ledger_on_hand, i.reserved, coalesce(sum(m.reserved_delta), 0) as ledger_reserved
    from inventory i left join stock_movements m on m.variant_id = i.variant_id and m.warehouse_id = i.warehouse_id
    group by i.id having i.on_hand <> coalesce(sum(m.on_hand_delta), 0) or i.reserved <> coalesce(sum(m.reserved_delta), 0) or i.damaged <> coalesce(sum(m.damaged_delta), 0)`)
  return rows
}
