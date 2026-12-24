import { Router } from 'express'
import { and, desc, eq, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm'
import multer from 'multer'
import { z } from 'zod'
import { ALL_PERMISSIONS, DUE_LANGUAGES, FOLLOWUPS, GST_STATES, type DueLanguage, type Followup, MOVEMENT_TYPES, ORDER_STATUSES, PAID_BY, PERMISSIONS, QUOTE_STATUSES, phoneKey, SUPER_ADMIN, TRADES, type Permission, type Settings, type Trade } from '@showroom/shared'
import { db, schema } from '../db/client.ts'
import { findPlaces, googleReady } from '../integrations/google-places.ts'
import { imageStore } from '../integrations/cloudinary.ts'
import { actor, can, requireStaff } from '../middleware/auth.ts'
import { dashboard, report, REPORTS } from '../modules/admin/analytics.service.ts'
import { insights } from '../modules/admin/insights.service.ts'
import * as tools from '../modules/admin/tools.service.ts'
import { destroyUserSessions, hashPassword } from '../modules/auth/auth.service.ts'
import { findProduct, findProducts } from '../modules/catalog/catalog.repository.ts'
import { productInput, removeProduct, saveProduct, setCollectionProducts } from '../modules/catalog/catalog.service.ts'
import * as inv from '../modules/inventory/inventory.service.ts'
import * as stock from '../modules/inventory/stock.service.ts'
import { findDrift } from '../modules/inventory/ledger.ts'
import * as media from '../modules/media/media.service.ts'
import * as orders from '../modules/orders/orders.service.ts'
import * as po from '../modules/purchasing/purchasing.service.ts'
import { quotationPdf } from '../modules/quotations/quotation-pdf.ts'
import * as quotes from '../modules/quotations/quotations.service.ts'
import { challanPdf, creditNotePdf, salePdf } from '../modules/sales/sale-pdf.ts'
import { receiptPdf, statementPdf } from '../modules/dues/dues-pdf.ts'
import * as dues from '../modules/dues/dues.service.ts'
import * as sale from '../modules/sales/sales.service.ts'
import { getSettings, saveSettings, withImages } from '../modules/settings/settings.service.ts'
import { audit } from '../utils/audit.ts'
import { crudRouter } from '../utils/crud.ts'
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts'
import { like, moneyInput, paged, pageQuery, phoneInput, qtyInput, slugify, uuidParam } from '../utils/misc.ts'
import { addressInput, returnInput } from './store.routes.ts'

const { users, roles, rolePermissions, auditLogs, reviews, products, customerNotes, mediaAssets, collectionProducts, categories } = schema
export const adminRoutes = Router()
const r = adminRoutes
r.use(requireStaff, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
const idOf = (req: { params: unknown }) => uuidParam.parse(req.params).id
const text = (max = 200) => z.string().trim().max(max)
const optText = (max = 200) => text(max).nullish().transform((v) => v || null)
const name = text(160).min(2)
const gstinInput = z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15 character GSTIN').nullish().or(z.literal('').transform(() => null))
const imageId = z.uuid().nullish().transform((v) => v ?? null)
const slugged = (v: Record<string, unknown>) => ({ ...v, slug: slugify(String(v.slug || v.name)) })
const base = { name, slug: text().optional(), description: text(2000).default(''), isActive: z.boolean().default(true) }

r.get('/dashboard', can('dashboard.view'), async (_q, res) => { res.json(await dashboard()) })
r.get('/insights', can('dashboard.view'), async (req, res) => { res.json(await insights(z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30).parse(req.query.days ?? 30))) })
r.get('/search', async (req, res) => { res.json(await tools.quickFind(z.string().trim().min(2).max(100).parse(req.query.q), actor(req).permissions)) })
r.get('/badges', async (req, res) => { res.json({ enquiries: actor(req).permissions.includes('customers.view') ? await db.$count(schema.contactEnquiries, eq(schema.contactEnquiries.isHandled, false)) : 0 }) })
r.get('/reports/:kind', can('reports.view'), async (req, res) => {
  const kind = z.enum(REPORTS).parse(req.params.kind)
  const q = z.object({ from: z.iso.date(), to: z.iso.date() }).parse(req.query); res.json(await report(kind, q.from, q.to))
})

r.use('/categories', crudRouter({
  table: categories, view: ['catalog.view'], manage: 'catalog.manage', search: ['name'], orderBy: ['sortOrder', 'name'], image: 'imageId',
  input: z.object({ ...base, parentId: z.uuid().nullish().transform((v) => v ?? null), imageId, specTemplate: z.array(text(80)).max(40).default([]), sortOrder: z.coerce.number().int().default(0) }),
  prepare: async (v, id) => {
    if (id && v.parentId) {
      const { rows } = await db.execute(sql`with recursive t as (select id, parent_id from categories where id = ${v.parentId} union select c.id, c.parent_id from categories c join t on c.id = t.parent_id) select 1 from t where id = ${id}`)
      if (rows.length) throw badRequest('A category cannot sit inside itself')
    }
    return slugged(v)
  },
}))
r.use('/brands', crudRouter({ table: schema.brands, view: ['catalog.view'], manage: 'catalog.manage', search: ['name'], orderBy: ['name'], image: 'logoId', input: z.object({ ...base, logoId: imageId, isFeatured: z.boolean().default(false) }), prepare: slugged }))
r.use('/warehouses', crudRouter({ table: schema.warehouses, view: ['inventory.view', 'purchases.view', 'orders.view'], manage: 'warehouses.manage', search: ['name', 'code'], orderBy: ['name'], input: z.object({ code: text(20).min(1).transform((s) => s.toUpperCase()), name, address: text(500).default(''), contactName: optText(), contactPhone: optText(20), isActive: z.boolean().default(true) }) }))
r.use('/banners', crudRouter({ table: schema.banners, view: ['content.manage'], manage: 'content.manage', search: ['title'], orderBy: ['placement', 'sortOrder'], image: 'imageId', input: z.object({ placement: z.enum(['hero', 'gallery', 'promo']), eyebrow: text(80).default(''), title: text(160).min(1), subtitle: text(400).default(''), ctaLabel: text(40).default(''), ctaHref: text(300).regex(/^(\/(?!\/)|https:\/\/|$)/, 'Use a path like /products or an https link').default(''), imageId, isActive: z.boolean().default(true), sortOrder: z.coerce.number().int().default(0) }) }))
r.get('/collections/:id/products', can('content.manage'), async (req, res) => {
  const ids = (await db.select({ id: collectionProducts.productId }).from(collectionProducts).where(eq(collectionProducts.collectionId, idOf(req))).orderBy(collectionProducts.sortOrder)).map((x) => x.id)
  const { items } = await findProducts({ page: 1, pageSize: 200, ids, status: 'any' }); res.json(ids.flatMap((i) => items.find((p) => p.id === i) ?? []))
})
r.put('/collections/:id/products', can('content.manage'), async (req, res) => { await setCollectionProducts(idOf(req), z.object({ productIds: z.array(z.uuid()).max(200) }).parse(req.body).productIds); res.status(204).end() })
r.use('/collections', crudRouter({ table: schema.collections, view: ['content.manage'], manage: 'content.manage', search: ['name'], orderBy: ['sortOrder', 'name'], image: 'imageId', input: z.object({ ...base, imageId, isFeatured: z.boolean().default(false), sortOrder: z.coerce.number().int().default(0) }), prepare: slugged }))

r.get('/products', can('catalog.view'), async (req, res) => {
  const q = pageQuery.extend({ status: z.enum(['draft', 'active', 'archived', 'any']).default('any'), category: text().optional(), gap: z.enum(['photo', 'description']).optional() }).parse(req.query)
  const { items, total } = await findProducts(q); res.json(paged(items, total, q))
})
r.get('/products/export', can('catalog.view'), async (_q, res) => { res.json(await tools.exportProducts()) })
r.post('/products/bulk', can('catalog.manage'), async (req, res) => { const i = tools.bulkInput.parse(req.body), { changed, before } = await tools.bulkEdit(i); await audit(req, `bulk:${i.action}`, 'products', null, { ...i, before }); res.json({ changed }) })
r.post('/products/import', can('catalog.manage'), async (req, res) => { const x = await tools.importPrices(tools.importInput.parse(req.body)); if (x.applied && x.changes.length) await audit(req, 'import', 'products', null, { changes: x.changes }); res.json(x) })
r.post('/products/:id/duplicate', can('catalog.manage'), async (req, res) => { const x = await tools.duplicateProduct(idOf(req)); await audit(req, 'duplicate', 'products', x.id, { name: x.name, from: idOf(req) }); res.status(201).json(x) })
r.get('/products/:id', can('catalog.view'), async (req, res) => { const p = await findProduct({ id: idOf(req) }, true); if (!p) throw notFound('Product'); res.json(p) })
r.post('/products', can('catalog.manage'), async (req, res) => { const i = productInput.parse(req.body), id = await saveProduct(i); await audit(req, 'create', 'products', id, { name: i.name }); res.status(201).json({ id }) })
r.put('/products/:id', can('catalog.manage'), async (req, res) => { const i = productInput.parse(req.body), id = await saveProduct(i, idOf(req)); await audit(req, 'update', 'products', id, { name: i.name, prices: i.variants.map((v) => ({ sku: v.sku, price: v.price, discount: v.discountPercent })) }); res.json({ id }) })
r.delete('/products/:id', can('catalog.manage'), async (req, res) => { const p = await removeProduct(idOf(req)); await audit(req, 'delete', 'products', idOf(req), p); res.status(204).end() })

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file')
const mediaPerms: Permission[] = ['content.manage', 'catalog.manage', 'inventory.manage', 'purchases.receive']
r.get('/media', can(...mediaPerms), async (req, res) => { res.json({ ...(await media.listImages(pageQuery.extend({ folder: z.enum(media.FOLDERS).optional().or(z.literal('products')) }).parse(req.query))), folders: media.FOLDERS, configured: imageStore().configured() }) })
r.post('/media', can(...mediaPerms), upload, async (req, res) => {
  if (!req.file) throw badRequest('Choose an image')
  const i = z.object({ folder: z.enum(media.FOLDERS), altText: text(300).default('') }).parse(req.body)
  const a = await media.uploadImage(req.file.buffer, { ...i, userId: actor(req).id }); await audit(req, 'upload', 'media_assets', a.id, { publicId: a.publicId }); res.status(201).json(a)
})
r.get('/media/:id/usage', can(...mediaPerms), async (req, res) => { res.json(await media.imageUsage(idOf(req))) })
r.patch('/media/:id', can(...mediaPerms), async (req, res) => { const [a] = await db.update(mediaAssets).set(z.object({ altText: text(300) }).parse(req.body)).where(eq(mediaAssets.id, idOf(req))).returning(); if (!a) throw notFound('Image'); res.json(a) })
r.post('/media/:id/replace', can('content.manage', 'catalog.manage'), upload, async (req, res) => { if (!req.file) throw badRequest('Choose an image'); const a = await media.replaceImage(idOf(req), req.file.buffer); await audit(req, 'replace', 'media_assets', a.id, { publicId: a.publicId }); res.json(a) })
r.delete('/media/:id', can('content.manage', 'catalog.manage'), async (req, res) => { const places = z.coerce.number().int().min(0).default(0).parse(req.query.places), from = await media.deleteImage(idOf(req), { places, may: (p) => actor(req).permissions.includes(p) }); await audit(req, 'delete', 'media_assets', idOf(req), { removedFrom: from }); res.status(204).end() })

const at = { variantId: z.uuid(), warehouseId: z.uuid() }
r.get('/inventory', can('inventory.view'), async (req, res) => { res.json(await inv.listInventory(pageQuery.extend({ variantId: z.uuid().optional(), warehouseId: z.uuid().optional(), level: z.enum(['low', 'out', 'in']).optional(), categoryId: z.uuid().optional(), sort: z.enum(inv.STOCK_SORTS).optional() }).parse(req.query))) })
r.get('/inventory/categories', can('inventory.view'), async (_q, res) => { res.json(await stock.categoryStock()) })
r.post('/inventory/items', can('catalog.manage'), async (req, res) => {
  const i = stock.itemInput.parse(req.body); if (i.opening.length && !actor(req).permissions.includes('inventory.manage')) throw forbidden()
  const x = await stock.createItem(i, actor(req).id); await audit(req, 'create', 'products', x.id, { name: i.name, sku: x.sku, opening: i.opening }); res.status(201).json(x)
})
r.patch('/inventory/variants/:id', can('inventory.manage'), async (req, res) => { const i = z.object({ minStock: z.coerce.number().min(0).max(10_000_000), racks: z.array(z.object({ warehouseId: z.uuid(), rackLocation: optText(80) })).max(100).default([]) }).parse(req.body); await stock.updateStockSettings(idOf(req), i); await audit(req, 'update', 'inventory', idOf(req), i); res.status(204).end() })
r.get('/stock-counts', can('inventory.view'), async (req, res) => { res.json(await stock.listCounts(pageQuery.extend({ warehouseId: z.uuid().optional(), status: z.enum(['open', 'applied', 'cancelled']).optional() }).parse(req.query))) })
r.post('/stock-counts', can('inventory.manage', 'inventory.adjust'), async (req, res) => { const i = z.object({ warehouseId: z.uuid(), categoryId: z.uuid().nullish().or(z.literal('').transform(() => null)), note: optText(500) }).parse(req.body), x = await stock.openCount(i, actor(req).id); await audit(req, 'create', 'stock_counts', x.id, { number: x.number }); res.status(201).json(x) })
r.get('/stock-counts/:id', can('inventory.view'), async (req, res) => { res.json(await stock.getCount(idOf(req))) })
r.put('/stock-counts/:id/items', can('inventory.manage', 'inventory.adjust'), async (req, res) => { const i = z.object({ variantId: z.uuid(), countedQty: z.number().min(0).max(10_000_000).nullable() }).parse(req.body); res.json(await stock.saveCounted(idOf(req), i, actor(req).id)) })
r.post('/stock-counts/:id/apply', can('inventory.adjust'), async (req, res) => { const x = await stock.applyCount(idOf(req), actor(req).id); await audit(req, 'apply', 'stock_counts', idOf(req), x); res.json(x) })
r.post('/stock-counts/:id/cancel', can('inventory.manage', 'inventory.adjust'), async (req, res) => { await stock.cancelCount(idOf(req), actor(req).id); await audit(req, 'cancel', 'stock_counts', idOf(req)); res.status(204).end() })
r.get('/inventory/reconciliation', can('inventory.view'), async (_q, res) => { res.json({ drift: await findDrift(db) }) })
r.get('/inventory/movements', can('inventory.view'), async (req, res) => { res.json(await inv.listMovements(pageQuery.extend({ variantId: z.uuid().optional(), warehouseId: z.uuid().optional(), type: z.enum(MOVEMENT_TYPES).optional() }).parse(req.query))) })
r.get('/inventory/slabs', can('inventory.view'), async (req, res) => { res.json(await inv.adminSlabs(pageQuery.extend({ variantId: z.uuid().optional(), warehouseId: z.uuid().optional(), status: z.enum(['available', 'reserved', 'sold', 'damaged']).optional() }).parse(req.query))) })
r.get('/inventory/variants/:id', can('inventory.view'), async (req, res) => { res.json(await inv.variantStock(idOf(req))) })
r.post('/inventory/stock-in', can('inventory.manage'), async (req, res) => { const i = z.object({ ...at, quantity: qtyInput, unitCost: moneyInput.nullish(), batchNumber: optText(60), note: optText(500), imageId }).parse(req.body); const x = await inv.stockIn(i, actor(req).id); await audit(req, 'stock_in', 'inventory', i.variantId, i); res.status(201).json(x) })
r.post('/inventory/stock-out', can('inventory.manage'), async (req, res) => { const i = z.object({ ...at, quantity: qtyInput, kind: z.enum(['stock_out', 'damage']), slabId: z.uuid().nullish(), note: text(500).min(3, 'Give a reason'), imageId }).parse(req.body); const x = await inv.stockOut(i, actor(req).id); await audit(req, i.kind, 'inventory', i.variantId, i); res.status(201).json(x) })
r.post('/inventory/adjustments', can('inventory.adjust'), async (req, res) => { const i = z.object({ ...at, countedQty: z.coerce.number().min(0).max(10_000_000), reason: text(500).min(3, 'Give a reason'), imageId }).parse(req.body); const x = await inv.adjust(i, actor(req).id); await audit(req, 'adjust', 'inventory', i.variantId, i); res.status(201).json(x) })
r.get('/inventory/transfers', can('inventory.view'), async (req, res) => { res.json(await inv.listTransfers(pageQuery.extend({ warehouseId: z.uuid().optional() }).parse(req.query))) })
r.get('/inventory/transfers/:number/pdf', can('inventory.view'), async (req, res) => { const t = await inv.getTransfer(text(40).parse(req.params.number)); res.type('application/pdf').attachment(`${t.number}.pdf`); challanPdf(t, await getSettings()).pipe(res) })
r.post('/inventory/transfers', can('inventory.manage'), async (req, res) => { const i = z.object({ fromWarehouseId: z.uuid(), toWarehouseId: z.uuid(), vehicle: optText(40), note: optText(500), items: z.array(z.object({ variantId: z.uuid(), quantity: qtyInput, slabId: z.uuid().nullish() })).min(1, 'Add at least one item').max(200) }).parse(req.body); const x = await inv.transfer(i, actor(req).id); await audit(req, 'transfer', 'inventory', x.number, i); res.status(201).json(x) })
r.get('/godowns', can('inventory.view'), async (_q, res) => { res.json(await inv.warehouseSummary()) })
r.post('/inventory/supplier-returns', can('inventory.manage'), async (req, res) => { const i = z.object({ ...at, supplierId: z.uuid(), quantity: qtyInput, source: z.enum(['good', 'damaged']), credit: moneyInput, note: text(500).min(3) }).parse(req.body); const x = await inv.supplierReturn(i, actor(req).id); await audit(req, 'supplier_return', 'inventory', i.variantId, i); res.status(201).json(x) })
r.post('/inventory/slabs', can('inventory.manage'), async (req, res) => { const i = inv.slabInput.extend(at).parse(req.body); const { variantId, warehouseId, ...s } = i; const x = await inv.createSlab({ variantId, warehouseId }, s, actor(req).id); await audit(req, 'create', 'inventory_slabs', x.id, { slabNumber: x.slabNumber }); res.status(201).json(x) })
r.patch('/inventory/slabs/:id', can('inventory.manage'), async (req, res) => { const i = z.object({ sellingPrice: moneyInput.optional(), rackLocation: optText(80).optional(), imageId: z.uuid().nullish() }).parse(req.body); const x = await inv.updateSlab(idOf(req), i); await audit(req, 'update', 'inventory_slabs', x.id, i); res.json(x) })

r.get('/suppliers/balances', can('purchases.view'), async (_q, res) => { res.json(await po.supplierBalances()) })
r.get('/suppliers/:id/account', can('purchases.view'), async (req, res) => { res.json(await po.supplierAccount(idOf(req))) })
r.post('/suppliers/:id/payments', can('purchases.manage'), async (req, res) => { const i = z.object({ amount: moneyInput.refine((v) => Number(v) > 0, 'Enter an amount'), note: text(300).default('') }).parse(req.body); await po.recordSupplierPayment(idOf(req), i.amount, i.note, actor(req).id); await audit(req, 'payment', 'suppliers', idOf(req), i); res.status(204).end() })
r.use('/suppliers', crudRouter({ table: schema.suppliers, view: ['purchases.view', 'inventory.view'], manage: 'purchases.manage', search: ['businessName', 'contactPerson', 'phone'], orderBy: ['businessName'], input: z.object({ businessName: name, contactPerson: optText(), phone: optText(20), email: z.email().nullish().or(z.literal('').transform(() => null)), address: optText(500), gstin: gstinInput, notes: optText(2000), isActive: z.boolean().default(true) }) }))
r.use('/mistris', crudRouter({ table: schema.mistris, view: ['customers.view'], manage: 'customers.manage', search: ['name', 'phone', 'phoneKey', 'otherPhone', 'area', 'notes'], filter: ['trade'], orderBy: ['name'],
  input: z.object({ name, phone: phoneInput, otherPhone: phoneInput.nullish().or(z.literal('').transform(() => null)), trade: z.enum(Object.keys(TRADES) as [Trade, ...Trade[]]), area: optText(), rate: optText(80), notes: optText(2000), isActive: z.boolean().default(true) }),
  prepare: async (v, id) => { const key = phoneKey(v.phone as string)!, [same] = await db.select({ id: schema.mistris.id, name: schema.mistris.name }).from(schema.mistris).where(eq(schema.mistris.phoneKey, key)); if (same && same.id !== id) throw conflict(`This mobile number is already saved for ${same.name}`); return { ...v, phoneKey: key } } }))
r.get('/purchases', can('purchases.view'), async (req, res) => { res.json(await po.listPOs(pageQuery.extend({ status: text(40).optional(), supplierId: z.uuid().optional(), warehouseId: z.uuid().optional() }).parse(req.query))) })
r.get('/purchases/:id', can('purchases.view'), async (req, res) => { res.json(await po.getPO(idOf(req))) })
r.post('/purchases', can('purchases.manage'), async (req, res) => { const i = z.object({ supplierId: z.uuid(), warehouseId: z.uuid(), notes: optText(2000), expectedAt: z.coerce.date().nullish(), items: z.array(z.object({ variantId: z.uuid(), quantity: qtyInput, unitCost: moneyInput, taxRate: z.coerce.number().min(0).max(100) })).min(1, 'Add at least one item') }).parse(req.body); const x = await po.createPO(i, actor(req).id); await audit(req, 'create', 'purchase_orders', x.id, { number: x.number, total: x.total }); res.status(201).json(x) })
r.post('/purchases/record', can('purchases.manage'), async (req, res) => {
  const missing = (['purchases.approve', 'purchases.receive'] as const).filter((p) => !actor(req).permissions.includes(p))
  if (missing.length) throw forbidden('Recording a purchase needs permission to approve and receive goods')
  const i = z.object({ idempotencyKey: z.uuid(), supplier: z.union([z.object({ id: z.uuid() }), z.object({ businessName: name, phone: optText(20) })]), warehouseId: z.uuid(), supplierInvoice: optText(100), billDate: z.iso.date().refine((d) => d <= sale.today(), 'The bill date cannot be in the future'), notes: optText(2000), paid: moneyInput.default('0.00'), paymentNote: optText(200),
    items: z.array(z.object({ variantId: z.uuid(), quantity: qtyInput, unitCost: moneyInput, taxRate: z.coerce.number().min(0).max(100), batchNumber: optText(60), slabs: z.array(inv.slabInput).max(200).optional() })).min(1, 'Add at least one item').max(200) }).parse(req.body)
  const x = await po.recordPurchase(i, actor(req).id); await audit(req, 'record', 'purchase_orders', x.id, { number: x.number, total: x.total, paid: i.paid }); res.status(201).json(x)
})
r.post('/purchases/:id/approve', can('purchases.approve'), async (req, res) => { const x = await po.setPOStatus(idOf(req), 'approved', actor(req).id); await audit(req, 'approve', 'purchase_orders', x.id, { number: x.number }); res.json(x) })
r.post('/purchases/:id/cancel', can('purchases.manage'), async (req, res) => { const x = await po.setPOStatus(idOf(req), 'cancelled', actor(req).id); await audit(req, 'cancel', 'purchase_orders', x.id, { number: x.number }); res.json(x) })
r.post('/purchases/:id/receipts', can('purchases.receive'), async (req, res) => {
  const n = z.coerce.number().min(0).max(1e7)
  const i = z.object({ supplierInvoice: optText(100), billDate: z.iso.date().nullish(), notes: optText(1000), items: z.array(z.object({ purchaseOrderItemId: z.uuid(), acceptedQty: n, damagedQty: n.default(0), batchNumber: optText(60), slabs: z.array(inv.slabInput).max(200).optional() })).min(1) }).parse(req.body)
  const x = await po.receiveGoods(idOf(req), i, actor(req).id); await audit(req, 'receive', 'purchase_orders', idOf(req), { grn: x.number }); res.status(201).json(x)
})

const paidBy = { amount: moneyInput.refine((v) => Number(v) > 0, 'Enter an amount'), method: z.enum(PAID_BY), reference: optText(100) }
r.get('/sales', can('orders.view'), async (req, res) => { res.json(await sale.listSales(pageQuery.extend({ from: z.iso.date().optional(), to: z.iso.date().optional(), warehouseId: z.uuid().optional(), show: z.enum(['due', 'refund', 'cancelled']).optional() }).parse(req.query))) })
r.get('/sales/customers', can('orders.manage'), async (req, res) => { res.json(await sale.pastCustomers(text(100).min(2).parse(req.query.q))) })
r.get('/sales/:id', can('orders.view'), async (req, res) => { res.json(await sale.getSale(idOf(req), actor(req).permissions.includes('reports.view'))) })
r.get('/sales/:id/pdf', can('orders.view'), async (req, res) => { const x = await sale.getSale(idOf(req)); res.type('application/pdf').attachment(`${x.number}.pdf`); salePdf(x, await getSettings()).pipe(res) })
r.get('/sales/:id/returns/:returnId/pdf', can('orders.view'), async (req, res) => { const x = await sale.getSale(idOf(req)), n = x.returns.find((y) => y.id === req.params.returnId); if (!n) throw notFound('Return'); res.type('application/pdf').attachment(`${n.number}.pdf`); creditNotePdf(x, n, await getSettings()).pipe(res) })
r.post('/sales', can('orders.manage'), async (req, res) => {
  const i = z.object({ idempotencyKey: z.uuid(), soldOn: z.iso.date(), dueOn: z.iso.date().nullish().or(z.literal('').transform(() => null)), customerName: name, customerPhone: phoneInput.nullish().or(z.literal('').transform(() => null)), customerGstin: gstinInput, customerAddress: optText(500), placeOfSupply: z.string().refine((v) => v in GST_STATES, 'Choose a state').nullish().or(z.literal('').transform(() => null)), notes: optText(1000), discount: moneyInput.default('0.00'), delivery: moneyInput.default('0.00'),
    items: z.array(z.object({ variantId: z.uuid(), slabId: z.uuid().nullish(), warehouseId: z.uuid(), quantity: qtyInput, unitPrice: moneyInput, taxRate: z.coerce.number().min(0).max(100) })).min(1, 'Add at least one item').max(200), payment: z.object(paidBy).nullish() }).parse(req.body)
  const x = await sale.createSale(i, actor(req).id); await audit(req, 'create', 'sales', x.id, { number: x.number, total: x.total, paid: i.payment?.amount ?? '0.00' }); res.status(201).json(x)
})
r.post('/sales/:id/payments', can('orders.manage'), async (req, res) => {
  const i = z.object({ kind: z.enum(['payment', 'refund']), ...paidBy }).parse(req.body)
  if (i.kind === 'refund' && !actor(req).permissions.includes('payments.confirm')) throw forbidden('You do not have permission to record refunds')
  await sale.addPayment(idOf(req), i, actor(req).id); await audit(req, i.kind, 'sales', idOf(req), i); res.status(204).end()
})
r.post('/sales/:id/returns', can('orders.manage'), async (req, res) => { const i = z.object({ reason: text(500).min(3, 'Give a reason'), items: z.array(z.object({ saleItemId: z.uuid(), quantity: qtyInput, warehouseId: z.uuid(), condition: z.enum(['good', 'damaged']) })).min(1, 'Choose what came back') }).parse(req.body); const x = await sale.returnGoods(idOf(req), i, actor(req).id); await audit(req, 'return', 'sales', idOf(req), { ...i, number: x.number, amount: x.amount }); res.status(201).json(x) })
r.post('/sales/:id/cancel', can('orders.manage'), async (req, res) => { const i = z.object({ reason: text(500).min(3, 'Give a reason') }).parse(req.body); const x = await sale.cancelSale(idOf(req), i.reason, actor(req).id); await audit(req, 'cancel', 'sales', x.id, { number: x.number, reason: i.reason }); res.status(204).end() })

/* Bakaya: one running account per customer. */
const optPhone = phoneInput.nullish().or(z.literal('').transform(() => null)), optDate = z.iso.date().nullish().or(z.literal('').transform(() => null)), language = z.enum(Object.keys(DUE_LANGUAGES) as [DueLanguage, ...DueLanguage[]])
/** Left out means unchanged; empty means cleared. */
const keepText = (max: number) => text(max).nullish().transform((v) => (v === undefined ? undefined : v || null))
const oldDue = { amount: moneyInput.refine((v) => Number(v) > 0, 'Enter an amount'), day: z.iso.date(), dueOn: optDate, note: optText(500) }
r.get('/dues', can('orders.view'), async (req, res) => { res.json(await dues.listDues(pageQuery.extend({ show: z.enum(dues.DUE_VIEWS).optional(), order: z.enum(['oldest', 'name']).optional() }).parse(req.query))) })
r.post('/dues', can('orders.manage'), async (req, res) => { const { name: who, phone, address, ...i } = z.object({ name, phone: optPhone, address: optText(500), ...oldDue }).parse(req.body); const x = await dues.addPerson({ name: who, phone, address }, i, actor(req).id); await audit(req, 'create', 'old_dues', x.id, { name: who, ...i }); res.status(201).json(x) })
r.get('/dues/receipts/:id/pdf', can('orders.view'), async (req, res) => { const x = await dues.getReceipt(idOf(req)); res.type('application/pdf').attachment(`${x.number}.pdf`); receiptPdf(x, await getSettings()).pipe(res) })
r.post('/dues/receipts/:id/void', can('payments.confirm'), async (req, res) => { const { reason } = z.object({ reason: text(500).min(3, 'Give a reason') }).parse(req.body); const x = await dues.voidReceipt(idOf(req), reason, actor(req).id); await audit(req, 'cancel', 'due_receipts', x.id, { number: x.number, amount: x.amount, reason }); res.status(204).end() })
r.post('/dues/old/:id/cancel', can('payments.confirm'), async (req, res) => { const x = await dues.cancelOldDue(idOf(req)); await audit(req, 'cancel', 'old_dues', x.id, { number: x.number, amount: x.amount }); res.status(204).end() })
r.get('/dues/:id', can('orders.view'), async (req, res) => { res.json(await dues.getAccount(idOf(req))) })
r.get('/dues/:id/pdf', can('orders.view'), async (req, res) => { const x = await dues.getAccount(idOf(req)); res.type('application/pdf').attachment(`Statement ${slugify(x.name) || 'customer'}.pdf`); statementPdf(x, await getSettings()).pipe(res) })
r.patch('/dues/:id', can('orders.manage'), async (req, res) => {
  const { join, ...i } = z.object({ name: name.optional(), phone: optPhone, address: keepText(500), note: keepText(1000), language: language.nullish(), remindersOff: z.boolean().optional(), join: z.boolean().default(false) }).parse(req.body)
  const x = await dues.updateAccount(idOf(req), i, join); await audit(req, x.joined ? 'join' : 'update', 'customer_accounts', x.id, { ...i, ...(x.joined && { from: idOf(req) }) }); res.json(x)
})
r.delete('/dues/:id', can('payments.confirm'), async (req, res) => { const x = await dues.deleteAccount(idOf(req)); await audit(req, 'delete', 'customer_accounts', idOf(req), x); res.status(204).end() })
r.post('/dues/:id/restore', can('payments.confirm'), async (req, res) => { const x = await dues.restoreAccount(idOf(req)); await audit(req, 'restore', 'customer_accounts', idOf(req), x); res.status(204).end() })
r.post('/dues/:id/old', can('orders.manage'), async (req, res) => { const i = z.object(oldDue).parse(req.body); const x = await dues.addOldDue(idOf(req), i, actor(req).id); await audit(req, 'create', 'old_dues', x.id, i); res.status(201).json(x) })
r.post('/dues/:id/collect', can('orders.manage'), async (req, res) => {
  const i = z.object({ idempotencyKey: z.uuid(), amount: moneyInput, waived: moneyInput.default('0.00'), method: z.enum(PAID_BY), reference: optText(100), note: optText(500), receivedOn: z.iso.date() }).parse(req.body)
  if (Number(i.waived) > 0 && !actor(req).permissions.includes('payments.confirm')) throw forbidden('You do not have permission to write off money')
  const x = await dues.collect(idOf(req), i, actor(req).id); await audit(req, 'payment', 'due_receipts', x.id, { number: x.number, amount: i.amount, waived: i.waived, method: i.method }); res.status(201).json(x)
})
r.post('/dues/:id/followups', can('orders.manage'), async (req, res) => { await dues.addFollowup(idOf(req), z.object({ kind: z.enum(Object.keys(FOLLOWUPS) as [Followup, ...Followup[]]), note: optText(1000), promisedOn: optDate }).parse(req.body), actor(req).id); res.status(201).end() })

r.get('/orders', can('orders.view'), async (req, res) => { res.json(await orders.listOrders(pageQuery.extend({ status: z.enum(ORDER_STATUSES).optional() }).parse(req.query))) })
r.get('/orders/:id', can('orders.view'), async (req, res) => { res.json(await orders.getOrder(idOf(req))) })
r.post('/orders/:id/status', can('orders.manage'), async (req, res) => { const i = z.object({ status: z.enum(ORDER_STATUSES), note: text(500).optional(), trackingInfo: text(300).optional() }).parse(req.body); await orders.changeStatus(idOf(req), i.status, actor(req).id, i); await audit(req, `status:${i.status}`, 'orders', idOf(req), i); res.status(204).end() })
r.post('/orders/:id/confirm-payment', can('payments.confirm'), async (req, res) => { const i = z.object({ reference: text(100).optional() }).parse(req.body); await orders.confirmPayment(idOf(req), actor(req).id, i.reference); await audit(req, 'payment_confirmed', 'orders', idOf(req), i); res.status(204).end() })
r.post('/orders/:id/record-refund', can('payments.confirm'), async (req, res) => { const i = z.object({ note: text(500).min(3) }).parse(req.body); await orders.recordRefund(idOf(req), actor(req).id, i.note); await audit(req, 'refund_recorded', 'orders', idOf(req), i); res.status(204).end() })
r.post('/orders/:id/returns', can('orders.manage'), async (req, res) => { res.status(201).json(await orders.requestReturn(idOf(req), actor(req).id, returnInput.parse(req.body))) })
r.post('/returns/:id/resolve', can('orders.manage'), async (req, res) => {
  const n = z.coerce.number().min(0)
  const i = z.object({ status: z.enum(['approved', 'rejected', 'completed']), note: text(500).optional(), warehouseId: z.uuid().optional(), inspections: z.array(z.object({ returnItemId: z.uuid(), restockedQty: n, damagedQty: n })).optional() }).parse(req.body)
  await orders.resolveReturn(idOf(req), actor(req).id, i); await audit(req, `return:${i.status}`, 'returns', idOf(req), i); res.status(204).end()
})

r.get('/quotations', can('quotations.view'), async (req, res) => { res.json(await quotes.listQuotations(pageQuery.extend({ status: z.enum(QUOTE_STATUSES).optional() }).parse(req.query))) })
r.get('/quotations/assignees', can('quotations.manage'), async (_q, res) => { res.json(await db.selectDistinct({ id: users.id, name: users.name }).from(users).innerJoin(rolePermissions, and(eq(rolePermissions.roleId, users.roleId), eq(rolePermissions.permissionKey, 'quotations.manage'))).where(eq(users.isActive, true))) })
r.get('/quotations/:id', can('quotations.view'), async (req, res) => { res.json(await quotes.getQuotation(idOf(req))) })
r.get('/quotations/:id/pdf', can('quotations.view'), async (req, res) => { const q = await quotes.getQuotation(idOf(req)); res.type('application/pdf').attachment(`${q.number}.pdf`); quotationPdf(q, await getSettings()).pipe(res) })
r.put('/quotations/:id', can('quotations.manage'), async (req, res) => {
  const i = z.object({ items: z.array(z.object({ variantId: z.uuid(), slabId: z.uuid().nullish(), quantity: qtyInput, unitPrice: moneyInput.nullable(), taxRate: z.coerce.number().min(0).max(100) })).max(200), discount: moneyInput, delivery: moneyInput, terms: text(5000), validUntil: z.coerce.date().nullable(), assignedTo: z.uuid().nullable() }).parse(req.body)
  await quotes.editQuotation(idOf(req), i, actor(req).id); await audit(req, 'update', 'quotations', idOf(req), { discount: i.discount, delivery: i.delivery, lines: i.items.length }); res.status(204).end()
})
r.post('/quotations/:id/status', can('quotations.manage'), async (req, res) => { const i = z.object({ status: z.enum(QUOTE_STATUSES), note: text(500).optional() }).parse(req.body); await quotes.changeQuoteStatus(idOf(req), i.status, actor(req).id, i.note); await audit(req, `status:${i.status}`, 'quotations', idOf(req), i); res.status(204).end() })
r.post('/quotations/:id/convert', can('quotations.manage'), async (req, res) => { const i = z.object({ shippingAddress: addressInput, paymentMethod: z.enum(['cod', 'manual']) }).parse(req.body); const x = await quotes.convertToOrder(idOf(req), actor(req).id, i); await audit(req, 'convert', 'quotations', idOf(req), x); res.status(201).json(x) })

r.get('/customers', can('customers.view'), async (req, res) => {
  const q = pageQuery.parse(req.query), where = and(isNull(users.roleId), q.q ? or(ilike(users.name, like(q.q)), ilike(users.email, like(q.q)), ilike(users.phone, like(q.q))) : undefined)
  const [items, total] = await Promise.all([db.select({ id: users.id, name: users.name, email: users.email, phone: users.phone, isActive: users.isActive, createdAt: users.createdAt, lastLoginAt: users.lastLoginAt, orderCount: sql<number>`(select count(*)::int from orders o where o.user_id = users.id)`, spent: sql<string>`(select coalesce(sum(o.total), 0)::numeric(16,2) from orders o where o.user_id = users.id and o.status <> 'cancelled')` }).from(users).where(where).orderBy(desc(users.createdAt), users.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.$count(users, where)])
  res.json(paged(items, total, q))
})
r.get('/customers/:id', can('customers.view'), async (req, res) => {
  const id = idOf(req), [c] = await db.select({ id: users.id, name: users.name, email: users.email, phone: users.phone, isActive: users.isActive, createdAt: users.createdAt, lastLoginAt: users.lastLoginAt }).from(users).where(and(eq(users.id, id), isNull(users.roleId)))
  if (!c) throw notFound('Customer')
  const page = { page: 1, pageSize: 20 }
  const [o, q, addresses, notes] = await Promise.all([orders.listOrders({ ...page, userId: id }), quotes.listQuotations({ ...page, userId: id }), db.select().from(schema.userAddresses).where(eq(schema.userAddresses.userId, id)), db.select({ id: customerNotes.id, body: customerNotes.body, createdAt: customerNotes.createdAt, author: users.name }).from(customerNotes).leftJoin(users, eq(users.id, customerNotes.authorId)).where(eq(customerNotes.userId, id)).orderBy(desc(customerNotes.createdAt))])
  res.json({ ...c, orders: o.items, quotations: q.items, addresses, notes })
})
r.post('/customers/:id/notes', can('customers.manage'), async (req, res) => { await db.insert(customerNotes).values({ userId: idOf(req), authorId: actor(req).id, body: z.object({ body: text(2000).min(1) }).parse(req.body).body }); res.status(201).end() })
r.patch('/customers/:id', can('customers.manage'), async (req, res) => { const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body); const u = await db.update(users).set({ isActive }).where(and(eq(users.id, idOf(req)), isNull(users.roleId))).returning(); if (!u.length) throw notFound('Customer'); if (!isActive) await destroyUserSessions(idOf(req)); await audit(req, isActive ? 'enable' : 'disable', 'users', idOf(req)); res.status(204).end() })
r.get('/enquiries', can('customers.view'), async (req, res) => { const q = pageQuery.extend({ status: z.enum(['open', 'handled']).optional() }).parse(req.query), t = schema.contactEnquiries, where = and(q.status && eq(t.isHandled, q.status === 'handled'), q.q ? or(ilike(t.name, like(q.q)), ilike(t.phone, like(q.q)), ilike(t.message, like(q.q))) : undefined); res.json(paged(await db.select().from(t).where(where).orderBy(t.isHandled, desc(t.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize), await db.$count(t, where), q)) })
r.patch('/enquiries/:id', can('customers.manage'), async (req, res) => { await db.update(schema.contactEnquiries).set(z.object({ isHandled: z.boolean().optional(), note: text(2000).optional() }).refine((v) => v.isHandled !== undefined || v.note !== undefined, 'Nothing to change').parse(req.body)).where(eq(schema.contactEnquiries.id, idOf(req))); res.status(204).end() })
r.get('/reviews', can('reviews.manage'), async (req, res) => {
  const q = pageQuery.extend({ status: z.enum(['pending', 'approved', 'rejected']).optional() }).parse(req.query), where = q.status && eq(reviews.status, q.status)
  res.json(paged((await db.select({ r: reviews, product: products.name, author: users.name }).from(reviews).innerJoin(products, eq(products.id, reviews.productId)).innerJoin(users, eq(users.id, reviews.userId)).where(where).orderBy(desc(reviews.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize)).map(({ r: x, ...y }) => ({ ...x, ...y })), await db.$count(reviews, where), q))
})
r.patch('/reviews/:id', can('reviews.manage'), async (req, res) => { const i = z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional(), isFeatured: z.boolean().optional() }).parse(req.body); await db.update(reviews).set(i).where(eq(reviews.id, idOf(req))); await audit(req, 'moderate', 'reviews', idOf(req), i); res.status(204).end() })

// Staff and roles. Nobody can hand out, or take over, more access than they hold themselves.
const roleWithPerms = async (id: string) => {
  const [x] = await db.select().from(roles).where(eq(roles.id, id)); if (!x) throw notFound('Role')
  return { ...x, permissions: (await db.select({ k: rolePermissions.permissionKey }).from(rolePermissions).where(eq(rolePermissions.roleId, id))).map((p) => p.k as Permission) }
}
const assertWithinOwnAccess = async (me: Express.Request['user'], roleId: string) => {
  const x = await roleWithPerms(roleId)
  if (me!.role!.key !== SUPER_ADMIN && (x.key === SUPER_ADMIN || x.permissions.some((p) => !me!.permissions.includes(p)))) throw forbidden('You cannot manage a role with more access than your own')
}
const lastSuperAdmin = async (id: string) => (await db.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.key, SUPER_ADMIN), eq(users.isActive, true)))).every((u) => u.id === id)
r.get('/roles', can('roles.manage', 'users.manage'), async (_q, res) => { const all = await db.select({ id: roles.id }).from(roles).orderBy(roles.name); res.json({ roles: await Promise.all(all.map((x) => roleWithPerms(x.id))), permissions: PERMISSIONS }) })
const roleBody = z.object({ name, permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])) })
const writeRole = (id: string | null, i: z.infer<typeof roleBody>) => db.transaction(async (tx) => {
  const [x] = id ? await tx.update(roles).set({ name: i.name }).where(eq(roles.id, id)).returning() : await tx.insert(roles).values({ name: i.name, key: slugify(i.name).replace(/-/g, '_') }).returning()
  await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, x!.id)); if (i.permissions.length) await tx.insert(rolePermissions).values(i.permissions.map((p) => ({ roleId: x!.id, permissionKey: p }))); return x!
})
const assertGrantable = (me: Express.Request['user'], perms: Permission[]) => { if (perms.some((p) => !me!.permissions.includes(p))) throw forbidden('You cannot grant a permission you do not have') }
r.post('/roles', can('roles.manage'), async (req, res) => { const i = roleBody.parse(req.body); assertGrantable(req.user, i.permissions); const x = await writeRole(null, i); await audit(req, 'create', 'roles', x.id, i); res.status(201).json(x) })
r.put('/roles/:id', can('roles.manage'), async (req, res) => { const i = roleBody.parse(req.body), cur = await roleWithPerms(idOf(req)); if (cur.key === SUPER_ADMIN) throw conflict('Super Admin always has full access'); await assertWithinOwnAccess(req.user, cur.id); assertGrantable(req.user, i.permissions); await writeRole(cur.id, i); await audit(req, 'update', 'roles', cur.id, { before: cur.permissions, after: i.permissions }); res.status(204).end() })
r.delete('/roles/:id', can('roles.manage'), async (req, res) => { const cur = await roleWithPerms(idOf(req)); if (cur.isSystem) throw conflict('Built-in roles cannot be deleted'); await assertWithinOwnAccess(req.user, cur.id); await db.delete(roles).where(eq(roles.id, cur.id)); await audit(req, 'delete', 'roles', cur.id, { name: cur.name }); res.status(204).end() })
r.get('/users', can('users.manage'), async (_q, res) => { res.json(await db.select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive, lastLoginAt: users.lastLoginAt, roleId: users.roleId, role: roles.name }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(isNotNull(users.roleId)).orderBy(users.name)) })
const pw = z.string().min(10, 'Use at least 10 characters').max(200)
r.post('/users', can('users.manage'), async (req, res) => { const i = z.object({ name, email: z.string().trim().toLowerCase().pipe(z.email()), password: pw, roleId: z.uuid() }).parse(req.body); await assertWithinOwnAccess(req.user, i.roleId); const [u] = await db.insert(users).values({ name: i.name, email: i.email, roleId: i.roleId, passwordHash: await hashPassword(i.password) }).returning({ id: users.id }); await audit(req, 'create', 'users', u!.id, { email: i.email, roleId: i.roleId }); res.status(201).json(u) })
r.patch('/users/:id', can('users.manage'), async (req, res) => {
  const id = idOf(req), i = z.object({ name: name.optional(), roleId: z.uuid().optional(), isActive: z.boolean().optional(), password: pw.optional() }).parse(req.body)
  const [u] = await db.select().from(users).where(and(eq(users.id, id), isNotNull(users.roleId))); if (!u) throw notFound('Staff account')
  if (id === actor(req).id && (i.isActive === false || (i.roleId && i.roleId !== u.roleId))) throw conflict('You cannot change your own role or disable yourself')
  await assertWithinOwnAccess(req.user, u.roleId!); if (i.roleId) await assertWithinOwnAccess(req.user, i.roleId)
  if ((i.isActive === false || (i.roleId && i.roleId !== u.roleId)) && (await lastSuperAdmin(id))) throw conflict('At least one active Super Admin is required')
  const { password, ...rest } = i
  await db.update(users).set({ ...rest, ...(password && { passwordHash: await hashPassword(password) }) }).where(eq(users.id, id))
  if (password || i.isActive === false) await destroyUserSessions(id)
  await audit(req, 'update', 'users', id, { ...rest, passwordReset: Boolean(password) }); res.status(204).end()
})
r.get('/google', can('settings.manage'), async (_q, res) => { res.json({ ready: googleReady() }) })
r.post('/google/find', can('settings.manage'), async (req, res) => { res.json(await findPlaces(z.object({ q: text(200).min(3) }).parse(req.body).q)) })
r.get('/settings', can('settings.manage'), async (_q, res) => { res.json(await withImages(await getSettings())) })
r.put('/settings', can('settings.manage'), async (req, res) => { const s = await saveSettings(z.record(z.string(), z.unknown()).parse(req.body) as Partial<Settings>); await audit(req, 'update', 'business_settings', null, { keys: Object.keys(req.body) }); res.json(s) })
r.get('/audit-logs', can('audit.view'), async (req, res) => { const q = pageQuery.parse(req.query), where = q.q ? or(ilike(auditLogs.actorEmail, like(q.q)), ilike(auditLogs.entity, like(q.q)), ilike(auditLogs.action, like(q.q))) : undefined; res.json(paged(await db.select().from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt), auditLogs.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize), await db.$count(auditLogs, where), q)) })
r.use(() => { throw notFound('Endpoint') })
