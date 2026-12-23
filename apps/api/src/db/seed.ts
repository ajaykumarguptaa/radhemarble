/** Demo catalogue for development. Creates no fake orders, customers, reviews or sales. */
import { eq, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { env } from '../config/env.ts'
import { productInput, saveProduct } from '../modules/catalog/catalog.service.ts'
import { addSlab, trackedVariant, whole } from '../modules/inventory/inventory.service.ts'
import { applyMovement, upsertBatch } from '../modules/inventory/ledger.ts'
import { getSettings } from '../modules/settings/settings.service.ts'
import { slugify } from '../utils/misc.ts'
import { bootstrapRoles, createStaff } from './bootstrap.ts'
import { db, pool, schema } from './client.ts'

const productionDemo = env.NODE_ENV === 'production'
if (productionDemo && process.env.IMPORT_DEMO_CATALOGUE !== '1') throw new Error('Explicit IMPORT_DEMO_CATALOGUE=1 is required for a hosted demo')
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
if (!productionDemo) {
  await bootstrapRoles()
  if (ADMIN_EMAIL && ADMIN_PASSWORD) await createStaff(ADMIN_EMAIL, ADMIN_PASSWORD, 'super_admin', 'Super Admin')
}
try {
await db.transaction(async (tx) => {
  // Serialize imports and reject non-empty catalogues without modifying their data.
  await tx.execute(sql`select pg_advisory_xact_lock(48392019)`)
  if (await tx.$count(schema.products)) { console.log('Catalogue is not empty; nothing seeded'); return }
  if (productionDemo) {
    await tx.execute(sql`lock table categories, brands, media_assets, warehouses, products, collections, banners in share row exclusive mode`)
    const occupied = await Promise.all([tx.$count(schema.products), tx.$count(schema.categories), tx.$count(schema.brands), tx.$count(schema.mediaAssets), tx.$count(schema.warehouses), tx.$count(schema.collections), tx.$count(schema.banners)])
    if (occupied.some(Boolean)) throw new Error('Hosted demo requires an empty catalogue, media library and warehouses')
  }
  const [admin] = productionDemo
    ? await tx.select().from(schema.users).where(eq(schema.users.email, (ADMIN_EMAIL ?? '').toLowerCase())).limit(1)
    : await tx.select().from(schema.users).limit(1)
  if (!admin) throw new Error('Create the administrator before importing a catalogue')
  if (productionDemo) {
    const settings = await getSettings(tx)
    const demoSettings = {
      home: { ...settings.home, announcement: 'DEMO CATALOGUE — Sample products, prices and stock. Not actual availability.', newsletterEnabled: false },
      shop: { ...settings.shop, viewOnly: true },
    }
    for (const [key, value] of Object.entries(demoSettings)) await tx.insert(schema.businessSettings).values({ key, value }).onConflictDoUpdate({ target: schema.businessSettings.key, set: { value, updatedAt: new Date() } })
  }

const PHOTO: Record<string, [string, string]> = {
  livingConcrete: ['1600607687939-ce8a6c25118c', 'Open living room with pale stone floor and timber wall'], dining: ['1600607687920-4e2a09cf159d', 'Dining room with polished floor and black table'],
  bathGrey: ['1600566752355-35792bedcfea', 'Dark grey bathroom with freestanding bath'], bathWhite: ['1620626011761-996317b8d101', 'White bathroom with freestanding bath and vessel basin'],
  showerGlass: ['1584622650111-993a426fbf0a', 'Glass walk-in shower with chrome shower head'], bathClay: ['1507652313519-d4e9174996dd', 'Freestanding stone bath against a plaster wall'],
  kitchenMarble: ['1556911220-bff31c812dba', 'White kitchen with marble worktop'], loungeWarm: ['1618221195710-dd6b41faaea6', 'Warm toned living room'], bathBlack: ['1604709177225-055f99402ea3', 'Bathroom with black basin and round mirror'],
  vanityBlue: ['1595515106969-1ce29566ff1c', 'Wall-hung timber vanity with black taps'], bathDouble: ['1629079447777-1e605162dc8d', 'Double vanity with vessel basins and glass shower'], basinDouble: ['1595514535415-dae8580c416c', 'Two black vessel basins on an oak vanity'],
  mixer: ['1585704032915-c3400ca199e7', 'Chrome bath mixer with cross handles'], pipes: ['1607472586893-edb57bdc0e39', 'Pipework and valves on a brick wall'], drill: ['1504148455328-c376907d081c', 'Cordless drill driver'],
  bathTimber: ['1631889993959-41b4e9c6e3c5', 'Bathroom with built-in bath and wall-hung vanity'], oakFloor: ['1630699144867-37acec97df5a', 'Empty room with pale wood-look floor'], basinMarble: ['1576698483491-8c43f0862543', 'White vessel basin against veined marble'],
  basinClay: ['1603825491103-bd638b1873b0', 'Clay coloured basin with wall-mounted black taps'], kitchenSink: ['1541123437800-1bb1317badc2', 'White kitchen with undermount steel sink'], bathMosaic: ['1521783593447-5702b9bfd267', 'Freestanding bath beside a mosaic wall'],
  kitchenNavy: ['1588854337236-6889d631faa8', 'Dark blue kitchen with marble island'], kitchenOak: ['1600585152220-90363fe7e115', 'Kitchen island with oak stools'],
}
const assets = new Map<string, string>()
async function img(key: string, alt?: string) {
  if (assets.has(key)) return assets.get(key)!
  const photo = PHOTO[key]
  const [a] = await tx.insert(schema.mediaAssets).values(photo
    ? { provider: 'external', publicId: `unsplash/photo-${photo[0]}`, secureUrl: `https://images.unsplash.com/photo-${photo[0]}`, folder: 'showroom/showroom', altText: photo[1], format: 'jpg' }
    : { provider: 'external', publicId: `demo/${key}`, secureUrl: `/demo/${key}.webp`, folder: key.startsWith('slab') ? 'showroom/products/slabs' : key.startsWith('tile') ? 'showroom/products/tiles' : 'showroom/products/marble', altText: alt ?? key, format: 'webp', width: key.startsWith('slab') ? 1200 : 1000, height: key.startsWith('slab') ? 750 : 1000 }).returning()
  assets.set(key, a!.id); return a!.id
}
const cats = new Map<string, string>()
const TILE = ['Water absorption', 'Slip rating', 'Edge', 'Suitable for'], STONE = ['Origin', 'Sealing', 'Suitable for']
const cat = async (name: string, parent: string | null, image: string | null, description: string, specTemplate: string[] = [], alt?: string) => {
  const [c] = await tx.insert(schema.categories).values({ name, slug: slugify(name), parentId: parent ? cats.get(parent) : null, imageId: image ? await img(image, alt) : null, description, specTemplate, sortOrder: cats.size }).returning()
  cats.set(name, c!.id)
}
await cat('Tiles', null, 'tile-terrazzo', 'Floor and wall tiles by the box, with the coverage of every box stated.', TILE, 'Terrazzo-look tiles')
await cat('Marble', null, 'slab-calacatta-3', 'Individually numbered slabs. See the one you are buying.', STONE, 'Calacatta marble slab')
await cat('Granite', null, 'slab-whitegranite-1', 'Hard-wearing slabs for counters, stairs and thresholds.', STONE, 'Light granite')
await cat('Natural Stones', null, 'travertine', 'Travertine and sandstone for walls, floors and terraces.', STONE, 'Travertine')
await cat('Bathroom', null, 'basinMarble', 'Basins, baths, showers and taps that work together.')
await cat('Kitchen', null, 'kitchenSink', 'Sinks and fittings for working kitchens.')
await cat('Plumbing', null, 'pipes', 'Tools and fittings for the trade.')
await cat('Adhesives and Grout', null, null, 'Fixing and finishing materials matched to your tile.')
for (const [n, i, d] of [['Ceramic Tiles', 'tile-zellige', 'Glazed ceramic for walls and splashbacks.'], ['Vitrified Tiles', 'tile-concrete', 'Dense, low-porosity tiles for busy floors.'], ['Porcelain Tiles', 'tile-statuario', 'Fine-bodied porcelain, including stone and wood looks.'], ['Wall Tiles', 'tile-forest', 'Subway and handmade-look tiles.'], ['Floor Tiles', 'tile-terracotta', 'Tiles rated for foot traffic.']] as const) await cat(n, 'Tiles', i, d, TILE, n)
for (const [n, i, d] of [['Bathroom Faucets', 'mixer', 'Basin, bath and wall-mounted mixers.'], ['Showers', 'showerGlass', 'Shower heads and thermostatic sets.'], ['Washbasins', 'basinDouble', 'Vessel, wall-hung and counter basins.'], ['Sanitaryware', 'bathClay', 'Baths and bathroom suites.'], ['Toilets', null, 'Wall-hung and floor-mounted toilets.'], ['Bathroom Accessories', null, 'Rails, shelves and holders.']] as const) await cat(n, 'Bathroom', i, d)
await cat('Kitchen Sinks', 'Kitchen', 'kitchenSink', 'Steel and composite sinks.')
await cat('Plumbing Tools', 'Plumbing', 'drill', 'Tools for installation and repair.')
await cat('Tile Adhesives', 'Adhesives and Grout', null, 'Polymer-modified adhesives.'); await cat('Grout', 'Adhesives and Grout', null, 'Cement and epoxy grouts.')

const brands = new Map<string, string>()
for (const [name, description] of [['Corvane', 'Porcelain and vitrified tiles'], ['Pietra Nord', 'Marble, granite and natural stone'], ['Ostra', 'Basins, baths and bathroom suites'], ['Halden', 'Taps, showers and kitchen fittings'], ['Fieldline', 'Tools, adhesives and grouts']]) {
  const [b] = await tx.insert(schema.brands).values({ name: name!, slug: slugify(name!), description: description!, isFeatured: true }).returning(); brands.set(name!, b!.id)
}
const whs = await tx.insert(schema.warehouses).values([{ code: productionDemo ? 'DEMO-MAIN' : 'MAIN', name: productionDemo ? 'DEMO Showroom store' : 'Showroom store' }, { code: productionDemo ? 'DEMO-YARD' : 'YARD', name: productionDemo ? 'DEMO Stone yard' : 'Stone yard' }]).returning()
const [main, yard] = [whs[0]!.id, whs[1]!.id]

type P = Partial<Omit<z.input<typeof productInput>, 'variants'>> & { variants?: Record<string, unknown>[]; images: string[]; cat: string; brand: string; stock?: number[]; cost?: number }
const ids = new Map<string, string>()
let serial = 100
async function product(name: string, p: P) {
  const { images, cat: c, brand, stock, cost, variants = [], ...rest } = p
  const code = `${productionDemo ? 'DEMO-' : ''}${c.replace(/[^A-Z]/g, '').padEnd(2, 'X')}${++serial}`
  const imageIds: string[] = []; for (const i of images) imageIds.push(await img(i, name))
  const id = await saveProduct(productInput.parse({ name: productionDemo ? `${name} (Demo)` : name, sku: code, categoryId: cats.get(c), brandId: brands.get(brand), status: 'active', imageIds, ...rest, variants: variants.map((v, i) => ({ ...v, sku: `${code}-${i + 1}` })) }), undefined, tx)
  ids.set(name, id)
  const vs = await tx.select().from(schema.productVariants).where(eq(schema.productVariants.productId, id)).orderBy(schema.productVariants.sortOrder)
  for (const [i, q] of (stock ?? []).entries()) if (q > 0) {
    const variantId = vs[i]!.id, warehouseId = main!, unitCost = (cost ?? 100).toFixed(2)
    const { v, slabs } = await trackedVariant(tx, variantId)
    if (slabs) throw new Error('Slab stock requires individual measurements')
    whole(v.stockUnit, q)
    const batchId = await upsertBatch(tx, { variantId, warehouseId, batchNumber: `OPEN-${code}`, qty: q, unitCost })
    await applyMovement(tx, { variantId, warehouseId, type: 'stock_in', onHand: q, unitCost, batchId, note: productionDemo ? 'DEMO sample stock' : 'Opening stock', actorId: admin!.id })
  }
  return vs
}
const box = (size: string, l: number, w: number, pieces: number, price: number, extra: object = {}) => ({ name: size, size, lengthMm: l, widthMm: w, piecesPerUnit: pieces, coverageSqft: Math.round((l * w * pieces) / 92.90304) / 1000, price, priceUnit: 'sqft' as const, stockUnit: 'box' as const, minStock: 10, packaging: `${pieces} tiles per box`, ...extra })
const specs = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }))
const dense = specs({ 'Water absorption': 'Below 0.5%', 'Slip rating': 'R10', Edge: 'Rectified', 'Suitable for': 'Indoor floors and walls' })
const wall = specs({ 'Water absorption': '10 to 14%', Edge: 'Pressed', 'Suitable for': 'Indoor walls, splashbacks and showers' })

await product('Statuario Vein Porcelain', { cat: 'Porcelain Tiles', brand: 'Corvane', images: ['tile-statuario', 'bathDouble'], material: 'Porcelain', colour: 'White', finish: 'Polished', isFeatured: true, isNewArrival: true, shortDescription: 'Grey veining on a bright white body, without the upkeep of marble.', description: 'A large-format porcelain that carries the look of statuario marble across floors and walls. Vein direction varies between tiles, so lay out a few boxes before fixing.', specifications: dense, stock: [140, 64], cost: 1050, variants: [box('600 × 600 mm', 600, 600, 4, 98), box('600 × 1200 mm', 600, 1200, 2, 124, { discountPercent: 8 })] })
await product('Concrete Field', { cat: 'Vitrified Tiles', brand: 'Corvane', images: ['tile-concrete', 'livingConcrete', 'dining'], material: 'Vitrified', colour: 'Grey', finish: 'Matte', isFeatured: true, shortDescription: 'A quiet cement look with soft tonal movement.', description: 'Full-body vitrified tile for living areas, shops and offices. The matte surface hides dust and footprints.', specifications: dense, stock: [220, 90], cost: 780, variants: [box('600 × 600 mm', 600, 600, 4, 72), box('800 × 800 mm', 800, 800, 3, 86)] })
await product('Terrazzo Clay', { cat: 'Porcelain Tiles', brand: 'Corvane', images: ['tile-terrazzo'], material: 'Porcelain', colour: 'Multicolour', finish: 'Matte', isFeatured: true, isNewArrival: true, shortDescription: 'Clay, sage and cream chips on a warm ground.', description: 'A terrazzo look at tile thickness. Works across a whole floor or as a splashback.', specifications: dense, stock: [76], cost: 1180, variants: [box('600 × 600 mm', 600, 600, 4, 112)] })
await product('Oak Plank Natural', { cat: 'Floor Tiles', brand: 'Corvane', images: ['tile-oak', 'oakFloor', 'kitchenOak'], material: 'Porcelain', colour: 'Brown', finish: 'Matte', isFeatured: true, shortDescription: 'The warmth of oak boards in a tile you can mop.', description: 'Wood-look porcelain planks. Offset each row by no more than a third of the plank length for the flattest finish.', specifications: dense, stock: [118], cost: 990, variants: [box('200 × 1200 mm', 200, 1200, 5, 94)] })
await product('Walnut Plank', { cat: 'Floor Tiles', brand: 'Corvane', images: ['tile-walnut'], material: 'Porcelain', colour: 'Brown', finish: 'Matte', shortDescription: 'Deep walnut tones with natural grain variation.', specifications: dense, stock: [7], cost: 990, variants: [box('200 × 1200 mm', 200, 1200, 5, 94)] })
await product('Zellige Sage', { cat: 'Ceramic Tiles', brand: 'Corvane', images: ['tile-zellige'], material: 'Ceramic', colour: 'Green', finish: 'Glossy', isFeatured: true, isNewArrival: true, shortDescription: 'Handmade-look squares with a shifting sage glaze.', description: 'Every tile takes the glaze a little differently, so a finished wall catches light unevenly. That variation is intended.', specifications: wall, stock: [54], cost: 1320, variants: [box('100 × 100 mm', 100, 100, 50, 165)] })
await product('Metro Ivory', { cat: 'Wall Tiles', brand: 'Corvane', images: ['tile-subway'], material: 'Ceramic', colour: 'White', finish: 'Glossy', shortDescription: 'A warm white subway tile with a soft edge.', specifications: wall, stock: [160], cost: 520, variants: [box('75 × 300 mm', 75, 300, 44, 68)] })
await product('Metro Forest', { cat: 'Wall Tiles', brand: 'Corvane', images: ['tile-forest'], material: 'Ceramic', colour: 'Green', finish: 'Glossy', isFeatured: true, shortDescription: 'Deep green glaze for kitchens and shower walls.', specifications: wall, stock: [48], cost: 690, variants: [box('75 × 300 mm', 75, 300, 44, 88, { discountPercent: 10 })] })
await product('Terracotta Quarry', { cat: 'Floor Tiles', brand: 'Corvane', images: ['tile-terracotta'], material: 'Terracotta', colour: 'Terracotta', finish: 'Matte', shortDescription: 'Fired clay squares for kitchens and verandas.', specifications: specs({ 'Slip rating': 'R11', 'Suitable for': 'Indoor and covered outdoor floors', Sealing: 'Seal before and after grouting' }), stock: [66], cost: 610, variants: [box('300 × 300 mm', 300, 300, 11, 78)] })
await product('Slate Ground', { cat: 'Vitrified Tiles', brand: 'Corvane', images: ['tile-slate', 'bathGrey'], material: 'Vitrified', colour: 'Black', finish: 'Textured', shortDescription: 'Charcoal slate character for wet areas.', specifications: dense, stock: [0], cost: 800, variants: [box('600 × 600 mm', 600, 600, 4, 82)] })

const slabVariant = (price: number, thickness = '18 mm') => [{ name: `${thickness} slab`, thickness, price, priceUnit: 'sqft' as const, stockUnit: 'slab' as const, minStock: 1 }]
async function stone(name: string, key: string, n: number, price: number, p: Omit<P, 'images'>, extra: string[] = []) {
  const vs = await product(name, { ...p, images: [...Array.from({ length: n }, (_, i) => `slab-${key}-${i + 1}`), ...extra], tracksSlabs: true, variants: slabVariant(price) })
  for (let i = 1; i <= n; i++) {
    const lengthMm = 2700 + i * 90, widthMm = 1580 + i * 40, area = (lengthMm * widthMm) / 92903.04
    await addSlab(tx, { variantId: vs[0]!.id, warehouseId: yard! }, { slabNumber: `${productionDemo ? 'DEMO-' : ''}${key.slice(0, 3).toUpperCase()}-${String(serial)}-${i}`, lengthMm, widthMm, thicknessMm: 18, colour: p.colour, finish: p.finish, imageId: await img(`slab-${key}-${i}`, `${name}, slab ${i}`), purchaseCost: (area * price * 0.62).toFixed(2), sellingPrice: (Math.round((area * price) / 10) * 10).toFixed(2), rackLocation: `A${i}` }, { type: 'stock_in', actorId: admin!.id, note: productionDemo ? 'DEMO sample slab' : undefined })
  }
}
const marbleSpec = (o: string) => specs({ Origin: o, Sealing: 'Before use, then yearly', 'Suitable for': 'Indoor floors, walls and counters' })
await stone('Calacatta Oro', 'calacatta', 3, 780, { cat: 'Marble', brand: 'Pietra Nord', material: 'Marble', colour: 'White', finish: 'Polished', isFeatured: true, isNewArrival: true, shortDescription: 'Warm white ground with broad gold veins.', description: 'Bold, open veining that suits book-matched walls and islands. Choose neighbouring slabs for a continuous pattern.', specifications: marbleSpec('Italy') }, ['kitchenMarble'])
await stone('Statuario Bianco', 'statuario', 4, 690, { cat: 'Marble', brand: 'Pietra Nord', material: 'Marble', colour: 'White', finish: 'Polished', isFeatured: true, shortDescription: 'Bright white with fine to heavy grey veining.', description: 'The amount of veining changes a lot from slab to slab, so compare the photographs before you choose.', specifications: marbleSpec('Italy') }, ['basinMarble'])
await stone('Nero Marquina', 'marquina', 3, 460, { cat: 'Marble', brand: 'Pietra Nord', material: 'Marble', colour: 'Black', finish: 'Polished', isFeatured: true, shortDescription: 'Near-black marble cut by sharp white veins.', specifications: marbleSpec('Spain') })
await stone('Verde Foresta', 'verde', 2, 540, { cat: 'Marble', brand: 'Pietra Nord', material: 'Marble', colour: 'Green', finish: 'Honed', isNewArrival: true, shortDescription: 'Deep forest green with pale mineral lines.', specifications: marbleSpec('India') })
await stone('Ash White Granite', 'whitegranite', 3, 210, { cat: 'Granite', brand: 'Pietra Nord', material: 'Granite', colour: 'Grey', finish: 'Polished', isFeatured: true, shortDescription: 'Even grey and white grain for hard-working counters.', specifications: specs({ Origin: 'India', Sealing: 'Yearly', 'Suitable for': 'Counters, stairs and thresholds' }) })
await stone('Black Gold Granite', 'blackgalaxy', 2, 285, { cat: 'Granite', brand: 'Pietra Nord', material: 'Granite', colour: 'Black', finish: 'Polished', shortDescription: 'Black ground flecked with bronze.', specifications: specs({ Origin: 'India', Sealing: 'Yearly', 'Suitable for': 'Counters and vanity tops' }) })
await product('Travertine Classico', { cat: 'Natural Stones', brand: 'Pietra Nord', images: ['travertine', 'bathClay'], material: 'Travertine', colour: 'Beige', finish: 'Honed', isFeatured: true, isNewArrival: true, shortDescription: 'Banded beige stone, honed and left unfilled.', specifications: specs({ Origin: 'Turkey', Sealing: 'Before and after grouting' }), stock: [85], cost: 1500, variants: [box('300 × 600 mm', 300, 600, 6, 185)] })
await product('Desert Sandstone', { cat: 'Natural Stones', brand: 'Pietra Nord', images: ['sandstone'], material: 'Sandstone', colour: 'Beige', finish: 'Natural', shortDescription: 'Split-face paving for terraces and paths.', specifications: specs({ Origin: 'India', 'Slip rating': 'R12' }), stock: [120], cost: 620, variants: [box('300 × 600 mm', 300, 600, 6, 74)] })

const piece = (name: string, price: number, o: object = {}) => ({ name, price, priceUnit: 'piece' as const, stockUnit: 'piece' as const, minStock: 3, ...o })
await product('Lune Vessel Basin', { cat: 'Washbasins', brand: 'Ostra', images: ['basinMarble', 'bathWhite'], material: 'Ceramic', colour: 'White', finish: 'Glossy', isFeatured: true, shortDescription: 'A wide, shallow basin with a thin rim.', specifications: specs({ Mounting: 'Counter top', Overflow: 'None', 'Tap hole': 'None, use a wall or tall mixer' }), stock: [14], cost: 5200, variants: [piece('520 mm', 8900, { size: '520 mm', weightKg: 9 })] })
await product('Onda Basin', { cat: 'Washbasins', brand: 'Ostra', images: ['basinDouble', 'vanityBlue', 'bathBlack'], material: 'Composite', colour: 'Black', finish: 'Matte', isFeatured: true, isNewArrival: true, shortDescription: 'Matte black bowl that sits proud of the vanity.', specifications: specs({ Mounting: 'Counter top', Overflow: 'None' }), stock: [9, 4], cost: 5900, variants: [piece('400 mm', 9800, { size: '400 mm' }), piece('460 mm', 11200, { size: '460 mm' })] })
await product('Clay Pedestal Basin', { cat: 'Washbasins', brand: 'Ostra', images: ['basinClay'], material: 'Composite', colour: 'Terracotta', finish: 'Matte', shortDescription: 'A tall-sided basin in warm clay.', stock: [3], cost: 8200, variants: [piece('450 mm', 13900)] })
await product('Arden Freestanding Bath', { cat: 'Sanitaryware', brand: 'Ostra', images: ['bathClay', 'bathMosaic', 'bathWhite'], material: 'Solid surface', colour: 'White', finish: 'Matte', isFeatured: true, shortDescription: 'A deep oval bath with a slim lip.', specifications: specs({ Capacity: '240 litres', Waste: 'Centre, click-clack included' }), stock: [5, 2], cost: 52000, variants: [piece('1500 mm', 84000, { size: '1500 mm', weightKg: 105, minStock: 1 }), piece('1700 mm', 96000, { size: '1700 mm', weightKg: 122, minStock: 1 })] })
await product('Heritage Bath Mixer', { cat: 'Bathroom Faucets', brand: 'Halden', images: ['mixer'], material: 'Brass', colour: 'Chrome', finish: 'Polished', isFeatured: true, isNewArrival: true, shortDescription: 'Cross-handle mixer with hand shower and hose.', specifications: specs({ Body: 'Solid brass', Cartridge: 'Ceramic disc', 'Minimum pressure': '0.5 bar' }), stock: [18], cost: 8300, variants: [piece('Chrome', 13400, { discountPercent: 5 })] })
await product('Rainfall Shower Set', { cat: 'Showers', brand: 'Halden', images: ['showerGlass', 'bathDouble'], material: 'Brass', colour: 'Chrome', finish: 'Polished', isFeatured: true, shortDescription: 'Overhead shower with arm and concealed valve.', specifications: specs({ Head: '250 mm round', 'Flow rate': '9 litres per minute' }), stock: [11], cost: 9100, variants: [piece('Chrome', 15600)] })
await product('Undermount Steel Sink', { cat: 'Kitchen Sinks', brand: 'Halden', images: ['kitchenSink'], material: 'Stainless steel', colour: 'Steel', finish: 'Brushed', shortDescription: 'Deep single bowl for undermount fitting.', specifications: specs({ Gauge: '1.2 mm', Steel: '304 grade' }), stock: [16], cost: 5600, variants: [piece('600 × 450 mm', 8800)] })
await product('Cordless Drill Driver', { cat: 'Plumbing Tools', brand: 'Fieldline', images: ['drill'], material: 'Tool', colour: 'Red', shortDescription: 'Compact driver for brackets, clips and fixings.', specifications: specs({ Chuck: '13 mm keyless', Battery: 'Sold with one battery' }), stock: [12], cost: 4900, variants: [piece('18 V', 7400)] })
await product('Flex Tile Adhesive', { cat: 'Tile Adhesives', brand: 'Fieldline', images: [], material: 'Cement', colour: 'Grey', shortDescription: 'Polymer-modified adhesive for large tiles and stone.', specifications: specs({ Coverage: 'About 50 sq ft per bag at 6 mm', 'Open time': '30 minutes' }), stock: [90], cost: 520, variants: [{ name: '20 kg bag', price: 840, priceUnit: 'unit' as const, stockUnit: 'bag' as const, minStock: 20, weightKg: 20 }] })
await product('Fine Joint Grout', { cat: 'Grout', brand: 'Fieldline', images: [], material: 'Cement', colour: 'Multicolour', shortDescription: 'Smooth grout for joints from 1 to 6 mm.', stock: [40, 32], cost: 110, variants: ['Ivory', 'Charcoal'].map((c) => ({ name: `${c}, 1 kg`, colour: c, price: 190, priceUnit: 'unit' as const, stockUnit: 'bag' as const, minStock: 15 })) })
await product('Bespoke Stone Vanity Top', { cat: 'Marble', brand: 'Pietra Nord', images: ['vanityBlue'], material: 'Marble', shortDescription: 'Cut to your drawing, with basin and tap holes.', stock: [], variants: [{ name: 'Made to measure', price: null, priceUnit: 'quote' as const, stockUnit: 'unit' as const }] })

for (const [name, description, image, list] of [
  ['Quiet Neutrals', 'Pale stone, cement and warm white. Surfaces that let the light do the work.', 'livingConcrete', ['Concrete Field', 'Travertine Classico', 'Metro Ivory', 'Statuario Bianco', 'Lune Vessel Basin']],
  ['The Green Room', 'Sage glazes, forest tile and green marble for rooms with some depth.', 'bathMosaic', ['Zellige Sage', 'Metro Forest', 'Verde Foresta', 'Onda Basin']],
  ['Spa Bathroom', 'A freestanding bath, a rain shower and stone underfoot.', 'bathClay', ['Arden Freestanding Bath', 'Rainfall Shower Set', 'Travertine Classico', 'Heritage Bath Mixer', 'Clay Pedestal Basin']],
] as const) {
  const [c] = await tx.insert(schema.collections).values({ name, slug: slugify(name), description, imageId: await img(image), isFeatured: true }).returning()
  await tx.insert(schema.collectionProducts).values(list.map((n, i) => ({ collectionId: c!.id, productId: ids.get(n)!, sortOrder: i })))
}
await tx.insert(schema.banners).values([
  { placement: 'hero', eyebrow: productionDemo ? 'DEMO CATALOGUE' : 'Marble, tile and bath', title: 'Surfaces worth living with', subtitle: productionDemo ? 'Explore sample products, indicative prices and demonstration stock. Confirm actual availability with the showroom.' : 'Choose the exact slab, work out the boxes you need and see what is in stock today.', ctaLabel: 'Browse materials', ctaHref: '/products', imageId: await img('basinMarble'), sortOrder: 0 },
  ...(await Promise.all([['Double vanity in pale stone', 'bathDouble'], ['Black basin, grey porcelain', 'bathBlack'], ['Marble island, dark joinery', 'kitchenNavy'], ['Oak-look plank floor', 'oakFloor'], ['Warm neutrals', 'loungeWarm']].map(async ([title, i], n) => ({ placement: 'gallery' as const, title: title!, ctaHref: '/products', imageId: await img(i!), sortOrder: n })))),
])
console.log(`Seeded ${ids.size} products, ${cats.size} categories and ${assets.size} images`)
})
} finally { await pool.end() }
