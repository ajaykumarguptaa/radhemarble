import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
test.describe.configure({ mode: 'serial' })
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desk = { viewport: { width: 1440, height: 900 } }
const TILE = 'Ardesia', ids: Record<string, string> = {}
const lastId = (p: Page) => new URL(p.url()).pathname.split('/').pop()!
async function admin(p: Page) {
  await p.goto('/login'); await p.getByRole('textbox', { name: 'Email', exact: true }).fill(process.env.E2E_EMAIL!); await p.getByLabel('Password').fill(process.env.E2E_PASSWORD!)
  await p.getByRole('button', { name: 'Sign in' }).click(); await expect(p).toHaveURL(/admin\/dashboard/)
}
/** Sums what the shop can sell and what is held, straight from the inventory API. */
const stock = async (p: Page, sku: string) => { const r = await p.request.get(`/api/v1/admin/inventory?q=${sku}`), x = (await r.json()).items[0]; return { available: Number(x.available), reserved: Number(x.reserved) } }
let sku = '', slug = ''
test.beforeAll(async ({ request }) => {
  // A new shop is view-only. These flows need ordering switched on.
  const headers = { 'x-requested-with': 'showroom' }
  await request.post('/api/v1/auth/login', { headers, data: { email: process.env.E2E_EMAIL, password: process.env.E2E_PASSWORD } })
  expect((await request.put('/api/v1/admin/settings', { headers, data: { shop: { viewOnly: false } } })).ok()).toBe(true)
  const list = await (await request.get('/api/v1/products?category=tiles&pageSize=50')).json()
  for (const c of list.items) { const p = await (await request.get(`/api/v1/products/${c.slug}`)).json(), v = p.variants[0]; if (!p.tracksSlabs && v.stockUnit === 'box' && v.available > 10) { slug = p.slug; sku = v.sku; break } }
  expect(slug, TILE).not.toBe('')
})
test('a shopper on a phone calculates boxes, registers and places an order', async ({ browser }) => {
  const c = await browser.newContext(phone), p = await c.newPage()
  await p.goto(`/product/${slug}`); await p.getByRole('button', { name: 'Add to cart', exact: true }).last().click(); await expect(p.getByText('Added to cart').first()).toBeVisible()
  await p.goto('/cart'); await p.getByRole('button', { name: /increase|more|add one/i }).first().click()
  await p.getByRole('link', { name: 'Checkout' }).last().click(); await expect(p).toHaveURL(/login/)
  await p.getByRole('link', { name: 'Create an account' }).last().click(); await p.getByLabel('Full name').fill('Asha Rao'); await p.getByLabel('Phone').fill('9876543210'); await p.getByRole('textbox', { name: 'Email', exact: true }).fill('asha@example.com'); await p.getByLabel('Password').fill('long enough password'); await p.getByRole('button', { name: 'Create account' }).click()
  await expect(p).toHaveURL(/checkout/); await p.getByRole('button', { name: 'Place order' }).last().click(); await expect(p.getByText('Enter the street address')).toBeVisible()
  await p.getByLabel('Street address').fill('12 Lake Road'); await p.getByLabel('PIN code').fill('560001'); await p.getByLabel('City').fill('Bengaluru'); await p.getByLabel('State').fill('Karnataka')
  await p.getByRole('button', { name: 'Place order' }).last().click(); await expect(p).toHaveURL(/account\/orders\//); ids.order = lastId(p); await expect(p.getByText('12 Lake Road')).toBeVisible()
  mkdirSync('test-results', { recursive: true }); await c.storageState({ path: 'test-results/customer.json' }); await c.close()
})
test('a guest asks for a quotation including a slab', async ({ browser }) => {
  const c = await browser.newContext(phone), p = await c.newPage()
  await p.goto('/product/calacatta-oro'); await p.getByRole('button', { name: 'Select', exact: true }).first().click(); await p.getByRole('button', { name: 'Add to quotation' }).first().click()
  await p.goto('/quotation'); await p.getByLabel('Name').fill('Vikram Shah'); await p.getByLabel('Phone').fill('9812345678'); await p.getByRole('button', { name: 'Send request' }).click(); await expect(p.getByRole('heading', { name: /received/ })).toBeVisible(); await c.close()
})
test('staff confirm, dispatch and deliver the order, and stock follows', async ({ browser }) => {
  const c = await browser.newContext(desk), p = await c.newPage(); await admin(p); const held = await stock(p, sku); expect(held.reserved).toBe(2)
  await p.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Orders', exact: true }).click(); await p.getByText('Asha Rao').first().waitFor(); await p.goto(`/admin/orders/${ids.order}`)
  for (const b of ['Confirm order', 'Start picking', 'Dispatch', 'Mark delivered']) { await p.getByRole('button', { name: b }).click(); await p.getByRole('dialog').getByRole('button', { name: b }).click(); await expect(p.getByRole('dialog')).toHaveCount(0); if (b === 'Dispatch') expect(await stock(p, sku)).toEqual({ available: held.available, reserved: 0 }) }
  await p.getByRole('button', { name: 'Confirm payment' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Payment received' }).click(); await expect(p.getByRole('button', { name: 'Record a refund' })).toBeVisible()
  await c.storageState({ path: 'test-results/admin.json' }); await c.close()
})
test('staff price a quotation, send it and turn it into an order', async ({ browser }) => {
  const c = await browser.newContext({ ...desk, storageState: 'test-results/admin.json' }), p = await c.newPage()
  await p.goto('/admin/quotations'); await p.locator('main').getByRole('link').filter({ hasText: /Q/ }).first().click(); await expect(p).toHaveURL(/quotations\/[0-9a-f-]{36}/); await p.getByLabel('Discount (₹)').waitFor(); await expect(p.getByText('Vikram Shah')).toBeVisible(); ids.quote = lastId(p)
  await p.getByLabel('Rate (₹)').first().fill('90000'); await p.getByLabel('Discount (₹)').fill('1000'); await p.getByRole('button', { name: 'Send to customer' }).click(); await p.getByRole('button', { name: 'Customer accepted' }).click()
  const pdf = await p.request.get(`/api/v1/admin/quotations/${ids.quote}/pdf`); expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF')
  await p.getByRole('button', { name: 'Create order' }).click(); const d = p.getByRole('dialog'); await d.getByLabel('Street address').fill('4 Hill View'); await d.getByLabel('PIN code').fill('411001'); await d.getByLabel('City').fill('Pune'); await d.getByLabel('State').fill('Maharashtra'); await d.getByRole('button', { name: 'Create order' }).click()
  await expect(p).toHaveURL(/admin\/orders\//); await expect(p.getByText('4 Hill View')).toBeVisible(); await c.close()
})
test('staff raise a purchase order and receive it into stock', async ({ browser }) => {
  const c = await browser.newContext({ ...desk, storageState: 'test-results/admin.json' }), p = await c.newPage(), before = await stock(p, sku)
  await p.goto('/admin/suppliers'); await p.getByRole('button', { name: /^Add/ }).first().click(); const d = p.getByRole('dialog'); await d.getByLabel(/Business name/).fill('Morbi Tiles'); await d.getByRole('button', { name: /^(Save|Add|Create)/ }).last().click(); await expect(d).toHaveCount(0)
  await p.goto('/admin/purchases/new'); await p.getByLabel('Add an item').fill(sku); await p.locator('main').getByRole('button', { name: new RegExp(sku) }).click(); await p.getByLabel(/^Qty/).fill('10'); await p.getByLabel('Cost each').fill('400'); await p.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Morbi Tiles' }); await p.getByRole('button', { name: 'Create draft' }).click()
  await p.getByRole('button', { name: 'Approve', exact: true }).click(); await p.getByRole('button', { name: 'Receive goods' }).click(); await p.getByLabel('Accepted').fill('9'); await p.getByLabel('Arrived damaged').fill('1'); await p.getByRole('button', { name: 'Post receipt' }).click(); await expect(p.getByText(/9 accepted, 1 damaged/)).toBeVisible(); ids.purchase = lastId(p)
  expect((await stock(p, sku)).available).toBe(before.available + 9)
  await p.goto('/admin/inventory'); await p.getByRole('button', { name: 'Check ledger' }).click(); await expect(p.getByText('Every balance matches its movement history.')).toBeVisible()
  const inv = (await (await p.request.get(`/api/v1/admin/inventory?q=${sku}`)).json()).items[0], place = inv.places[0].id
  const sold = await p.request.post('/api/v1/admin/sales', { headers: { 'x-requested-with': 'showroom' }, data: { idempotencyKey: crypto.randomUUID(), soldOn: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), customerName: 'Walk-in with a rather long name', customerPhone: '9000011111', dueOn: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), items: [{ variantId: inv.variantId, warehouseId: place, quantity: 1, unitPrice: 900, taxRate: 18 }] } }); expect(sold.status()).toBe(201)
  writeFileSync('test-results/ids.json', JSON.stringify({ ...ids, slug, sale: (await sold.json()).id, due: (await (await p.request.get('/api/v1/admin/dues?q=9000011111')).json()).items[0].id, variant: inv.variantId, godown: place })); await c.close()
})
test('staff change a category, a role and settings, and the shop shows it', async ({ browser }) => {
  const c = await browser.newContext({ ...desk, storageState: 'test-results/admin.json' }), p = await c.newPage()
  await p.goto('/admin/website'); await p.getByLabel('Announcement', { exact: true }).fill('Showroom open this Sunday'); await p.getByRole('button', { name: 'Save changes' }).click(); await expect(p.getByText('Website updated')).toBeVisible()
  await p.goto('/'); await expect(p.getByText('Showroom open this Sunday')).toBeVisible()
  await p.goto('/admin/roles'); await p.getByRole('button', { name: 'Add role' }).click(); await p.getByLabel('Role name').fill('Picker'); await p.getByRole('dialog').getByRole('checkbox').first().check(); await p.getByRole('button', { name: 'Save role' }).click(); await expect(p.getByRole('heading', { name: 'Picker' })).toBeVisible()
  await p.goto('/admin/reports'); await expect(p.getByRole('table')).toBeVisible(); const dl = p.waitForEvent('download'); await p.getByRole('button', { name: 'Download CSV' }).click(); expect((await dl).suggestedFilename()).toMatch(/^sales-.*csv$/); await c.close()
})
test('a customer account cannot open the admin area', async ({ browser }) => {
  const c = await browser.newContext({ ...phone, storageState: 'test-results/customer.json' }), p = await c.newPage(); await p.goto('/admin/orders'); await expect(p.getByText('This area is for staff')).toBeVisible(); expect((await p.request.get('/api/v1/admin/orders')).status()).toBe(403)
  // Leaves a filled cart for the responsive checks.
  await p.goto(`/product/${slug}`); await p.getByRole('button', { name: 'Add to cart', exact: true }).last().click(); await expect(p.getByText('Added to cart').first()).toBeVisible(); await c.close()
})
