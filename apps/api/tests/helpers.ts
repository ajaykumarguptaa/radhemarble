import { sql } from 'drizzle-orm'
import request from 'supertest'
import { createApp } from '../src/app.ts'
import { bootstrapRoles, createStaff } from '../src/db/bootstrap.ts'
import { db, schema } from '../src/db/client.ts'

export const app = createApp()
export const PASSWORD = 'correct-horse-battery'
export const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)])
export async function reset() {
  const { rows } = await db.execute<{ t: string }>(sql`select string_agg(format('%I', tablename), ',') as t from pg_tables where schemaname = 'public'`)
  await db.execute(sql.raw(`truncate ${rows[0]!.t} cascade`)); await bootstrapRoles()
  await setViewOnly(false)
}
/** Most tests exercise ordering, so reset() turns it on. */
export const setViewOnly = (viewOnly: boolean) => db.insert(schema.businessSettings).values({ key: 'shop', value: { viewOnly } }).onConflictDoUpdate({ target: schema.businessSettings.key, set: { value: { viewOnly } } })
export class Client {
  agent = request.agent(app)
  private send = (m: 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => this.agent[m](`/api/v1${path}`).set('x-requested-with', 'showroom').send(body)
  get = (path: string) => this.agent.get(`/api/v1${path}`)
  post = this.send('post'); put = this.send('put'); patch = this.send('patch'); del = this.send('delete')
}
let n = 0
export async function customer() { const c = new Client(); await c.post('/auth/register', { name: 'Test Customer', email: `c${++n}-${Date.now()}@example.test`, password: PASSWORD }).expect(200); return c }
export async function staff(role: string) { const email = `${role}${++n}@example.test`; await createStaff(email, PASSWORD, role, role); const c = new Client(); await c.post('/auth/login', { email, password: PASSWORD }).expect(200); return c }
export const address = { name: 'Test Customer', phone: '9000000000', line1: '1 Test Street', city: 'Pune', state: 'Maharashtra', pincode: '411001' }
export const checkout = (c: Client, over: object = {}) => c.post('/orders', { shippingAddress: address, paymentMethod: 'cod', idempotencyKey: crypto.randomUUID(), ...over })

export async function catalogue(admin: Client) {
  const cat = (await admin.post('/admin/categories', { name: 'Tiles' }).expect(201)).body.id
  const wh = (await admin.post('/admin/warehouses', { code: 'w1', name: 'Main' }).expect(201)).body.id
  const wh2 = (await admin.post('/admin/warehouses', { code: 'w2', name: 'Second' }).expect(201)).body.id
  const make = async (o: object, v: object) => {
    const { id } = (await admin.post('/admin/products', { name: `P${++n}`, sku: `P-${n}`, categoryId: cat, status: 'active', taxRate: 18, variants: [{ sku: `V-${n}`, name: 'Std', price: 100, priceUnit: 'box', stockUnit: 'box', ...v }], ...o }).expect(201)).body
    const p = (await admin.get(`/admin/products/${id}`)).body
    return { id, slug: p.slug as string, variantId: p.variants[0].id as string, product: p }
  }
  const tile = await make({}, { price: 60, priceUnit: 'sqft', coverageSqft: 16, minStock: 2 })
  const marble = await make({ tracksSlabs: true }, { price: 300, priceUnit: 'sqft', stockUnit: 'slab' })
  const stock = (variantId: string, quantity: number, warehouseId = wh) => admin.post('/admin/inventory/stock-in', { variantId, warehouseId, quantity, unitCost: 500 }).expect(201)
  const slab = async (slabNumber: string) => (await admin.post('/admin/inventory/slabs', { variantId: marble.variantId, warehouseId: wh, slabNumber, lengthMm: 3048, widthMm: 1524, thicknessMm: 18, sellingPrice: 15000 }).expect(201)).body.id as string
  return { cat, wh, wh2, tile, marble, stock, slab }
}
export async function balance(variantId: string) {
  const { rows } = await db.execute<{ on: number; res: number; dam: number }>(sql`select coalesce(sum(on_hand),0)::float8 as on, coalesce(sum(reserved),0)::float8 as res, coalesce(sum(damaged),0)::float8 as dam from inventory where variant_id = ${variantId}`)
  return rows[0]!
}
export { db, schema }
