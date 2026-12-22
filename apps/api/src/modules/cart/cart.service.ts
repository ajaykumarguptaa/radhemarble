import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { computeTotals, fromPaise, stockUnitPricePaise, toPaise, type Settings } from '@showroom/shared'
import { db, schema, type Executor } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { newToken, sha256 } from '../auth/auth.service.ts'
import { availability } from '../catalog/catalog.repository.ts'
import { getSettings } from '../settings/settings.service.ts'

const { carts, cartItems, productVariants, products, categories, inventorySlabs, productImages, mediaAssets } = schema
export type CartOwner = { userId?: string; token?: string }

export async function findCart(o: CartOwner, ex: Executor = db) {
  if (!o.userId && !o.token) return null
  const [cart] = await ex.select().from(carts).where(o.userId ? eq(carts.userId, o.userId) : and(eq(carts.tokenHash, sha256(o.token!)), isNull(carts.userId)))
  return cart ?? null
}
/** Returns a fresh guest token when it had to create a guest cart. */
export async function ensureCart(o: CartOwner) {
  const found = await findCart(o)
  if (found) return { cart: found }
  if (o.userId) {
    await db.insert(carts).values({ userId: o.userId }).onConflictDoNothing()
    return { cart: (await findCart(o))! }
  }
  const token = newToken()
  const [cart] = await db.insert(carts).values({ tokenHash: sha256(token) }).returning()
  return { cart: cart!, token }
}
export const deliveryPaise = (goods: number, s: Settings) =>
  goods === 0 || (s.checkout.freeDeliveryAbove > 0 && goods >= toPaise(s.checkout.freeDeliveryAbove)) ? 0 : toPaise(s.checkout.deliveryCharge)

export async function readLines(cartId: string, ex: Executor = db) {
  const rows = await ex.select({
    id: cartItems.id, quantity: cartItems.quantity, variant: productVariants, slab: inventorySlabs,
    product: { id: products.id, name: products.name, slug: products.slug, taxRate: products.taxRate, status: products.status, deletedAt: products.deletedAt, tracksSlabs: products.tracksSlabs, categoryActive: categories.isActive },
    image: sql<string | null>`(select ${mediaAssets.secureUrl} from ${productImages} join ${mediaAssets} on ${mediaAssets.id} = ${productImages.assetId} where ${productImages.productId} = ${products.id} order by ${productImages.sortOrder} limit 1)`,
  }).from(cartItems).innerJoin(productVariants, eq(productVariants.id, cartItems.variantId)).innerJoin(products, eq(products.id, productVariants.productId)).innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(inventorySlabs, eq(inventorySlabs.id, cartItems.slabId)).where(eq(cartItems.cartId, cartId)).orderBy(asc(cartItems.createdAt), asc(cartItems.id))
  const stock = await availability(rows.map((r) => r.variant.id), ex)
  return rows.map((r) => {
    const { variant: v, slab, product: p } = r
    const available = slab ? (slab.status === 'available' ? 1 : 0) : (stock.get(v.id) ?? 0)
    const unitPaise = slab ? toPaise(slab.sellingPrice) : stockUnitPricePaise(v)
    const sellable = p.status === 'active' && !p.deletedAt && v.isActive && p.categoryActive
    const issue = !sellable ? 'No longer available' : unitPaise === null ? 'Price on request. Add it to a quotation instead.'
      : available <= 0 ? (slab ? 'This slab has been taken' : 'Out of stock') : r.quantity > available ? `Only ${available} left` : null
    return {
      id: r.id, variantId: v.id, slabId: slab?.id ?? null, productName: p.name, slug: p.slug, variantName: slab ? `${v.name}, slab ${slab.slabNumber}` : v.name, sku: v.sku,
      image: r.image, quantity: r.quantity, stockUnit: v.stockUnit, coverageSqft: slab ? slab.areaSqft : v.coverageSqft, taxRate: p.taxRate, available,
      unitPaise, unitPrice: unitPaise === null ? null : fromPaise(unitPaise), lineTotal: unitPaise === null ? null : fromPaise(Math.round(unitPaise * r.quantity)), issue,
    }
  })
}
export type CartLine = Awaited<ReturnType<typeof readLines>>[number]
export function cartTotals(lines: CartLine[], s: Settings) {
  const priced = lines.filter((l) => l.unitPaise !== null).map((l) => ({ unitPaise: l.unitPaise!, quantity: l.quantity, taxRate: l.taxRate }))
  const goods = priced.reduce((a, l) => a + Math.round(l.unitPaise * l.quantity), 0)
  return computeTotals(priced, { deliveryPaise: deliveryPaise(goods, s), pricesIncludeTax: s.checkout.pricesIncludeTax })
}
export async function viewCart(o: CartOwner) {
  const cart = await findCart(o)
  const settings = await getSettings()
  const lines = cart ? await readLines(cart.id) : []
  const t = cartTotals(lines, settings)
  return {
    items: lines.map(({ unitPaise: _, ...l }) => l), pricesIncludeTax: settings.checkout.pricesIncludeTax,
    totals: { subtotal: fromPaise(t.subtotal), tax: fromPaise(t.tax), delivery: fromPaise(t.delivery), total: fromPaise(t.total) },
  }
}
async function sellableVariant(variantId: string, slabId: string | null) {
  const [row] = await db.select({ v: productVariants, p: products }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(productVariants.id, variantId), eq(productVariants.isActive, true), eq(products.status, 'active'), isNull(products.deletedAt), eq(categories.isActive, true)))
  if (!row) throw notFound('Product')
  if (row.p.tracksSlabs && !slabId) throw badRequest('Choose a slab first')
  if (slabId) {
    const [slab] = await db.select().from(inventorySlabs).where(and(eq(inventorySlabs.id, slabId), eq(inventorySlabs.variantId, variantId)))
    if (!slab || slab.status !== 'available') throw conflict('That slab is no longer available', 'slab_unavailable')
  } else if (stockUnitPricePaise(row.v) === null) throw badRequest('This product is priced on request. Please ask for a quotation.')
  return row.v
}
const assertWhole = (unit: string, q: number) => { if (!['sqft', 'sqm'].includes(unit) && !Number.isInteger(q)) throw badRequest('Quantity must be a whole number') }

export async function addItem(cartId: string, i: { variantId: string; slabId?: string | null; quantity: number }) {
  const slabId = i.slabId ?? null
  const v = await sellableVariant(i.variantId, slabId)
  const quantity = slabId ? 1 : i.quantity
  assertWhole(v.stockUnit, quantity)
  const free = slabId ? 1 : ((await availability([v.id])).get(v.id) ?? 0)
  const [row] = await db.select({ q: cartItems.quantity }).from(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, v.id)))
  if (!slabId && (row?.q ?? 0) + quantity > free) throw conflict(free > 0 ? `Only ${free} in stock${row ? `, and ${row.q} already in your cart` : ''}` : 'Out of stock', 'insufficient_stock')
  await db.insert(cartItems).values({ cartId, variantId: v.id, slabId, quantity }).onConflictDoUpdate({
    target: [cartItems.cartId, cartItems.variantId, cartItems.slabId], set: { quantity: slabId ? sql`1` : sql`${cartItems.quantity} + excluded.quantity` },
  })
}
export async function setQuantity(cartId: string, itemId: string, quantity: number) {
  const [row] = await db.select({ i: cartItems, v: productVariants }).from(cartItems).innerJoin(productVariants, eq(productVariants.id, cartItems.variantId)).where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cartId)))
  if (!row) throw notFound('Cart item')
  if (row.i.slabId) throw badRequest('Each slab is a single piece')
  assertWhole(row.v.stockUnit, quantity)
  const free = (await availability([row.v.id])).get(row.v.id) ?? 0
  if (quantity > free && quantity > row.i.quantity) throw conflict(`Only ${free} in stock`, 'insufficient_stock')
  await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, itemId))
}
export const removeItem = (cartId: string, itemId: string) => db.delete(cartItems).where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cartId)))

/** On sign-in, folds the guest cart into the account cart. */
export async function mergeGuestCart(userId: string, token?: string) {
  if (!token) return
  const guest = await findCart({ token })
  if (!guest) return
  const { cart } = await ensureCart({ userId })
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into cart_items (cart_id, variant_id, slab_id, quantity) select ${cart.id}, variant_id, slab_id, quantity from cart_items where cart_id = ${guest.id}
      on conflict (cart_id, variant_id, slab_id) do update set quantity = greatest(cart_items.quantity, excluded.quantity)`)
    await tx.delete(carts).where(eq(carts.id, guest.id))
  })
}
