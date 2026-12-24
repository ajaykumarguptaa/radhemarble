import { z } from 'zod'
import { duesSettings } from './dues.ts'
const text = (d = '', max = 500) => z.string().trim().max(max).default(d)
const imageId = z.uuid().nullable().default(null)
/** Internal paths, https, phone and email only, so a saved link can never run a script. */
export const hrefSchema = z.string().trim().max(300).regex(/^(\/(?!\/)|https:\/\/|tel:|mailto:|$)/, 'Use a path like /products or an https link').default('')
export const SECTION_TYPES = { categories: 'Categories', products: 'Products', slabs: 'Slab viewer', rooms: 'Collections', gallery: 'Photo gallery', story: 'Photo with text', reasons: 'Reasons to buy', reviews: 'Customer reviews', google: 'Google reviews', brands: 'Brands', visit: 'Visit or contact', wordmark: 'Animated name' } as const
export type SectionType = keyof typeof SECTION_TYPES
export const sectionSchema = z.object({
  id: z.string().min(1).max(40), type: z.enum(Object.keys(SECTION_TYPES) as [SectionType, ...SectionType[]]), show: z.boolean().default(true),
  title: text('', 120), body: text('', 1000), ctaLabel: text('', 60), ctaHref: hrefSchema, cta2Label: text('', 60), cta2Href: hrefSchema, imageId,
  /** For products: popular, new, featured, category:<slug> or collection:<slug>. */
  source: z.string().regex(/^(popular|new|featured|(category|collection):[a-z0-9-]+)$/).default('popular'), layout: z.enum(['grid', 'row']).default('grid'),
  items: z.array(z.object({ title: text('', 80), body: text('', 300) })).max(8).default([]),
})
export type HomeSection = z.infer<typeof sectionSchema>
const DEFAULT_SECTIONS: z.input<typeof sectionSchema>[] = [
  { id: 'materials', type: 'categories', title: 'Shop by material', ctaLabel: 'All categories', ctaHref: '/categories' },
  { id: 'favourites', type: 'products', title: 'Showroom favourites', ctaLabel: 'Shop all', ctaHref: '/products?sort=popular', source: 'popular' },
  { id: 'wordmark', type: 'wordmark' },
  { id: 'slabs', type: 'slabs', title: 'Choose the exact slab', body: 'No two pieces of stone match. See photographs of each slab in stock, with its measurements and price.', ctaLabel: 'View this slab' },
  { id: 'tiles', type: 'products', title: 'Tiles by the box', body: 'Every box lists its coverage, so the price you compare is the price you pay.', ctaLabel: 'All tiles', ctaHref: '/category/tiles', source: 'category:tiles', layout: 'row' },
  { id: 'rooms', type: 'rooms', title: 'Rooms, put together' },
  { id: 'bathroom', type: 'products', title: 'Bathroom fittings', ctaLabel: 'All bathroom', ctaHref: '/category/bathroom', source: 'category:bathroom', layout: 'row' },
  { id: 'new', type: 'products', title: 'Just arrived', ctaLabel: 'All new arrivals', ctaHref: '/products?isNew=1', source: 'new', layout: 'row' },
  { id: 'gallery', type: 'gallery', title: 'Seen in place' },
  { id: 'reasons', type: 'reasons', title: 'Why buy from us', items: [
    { title: 'Slabs you can see', body: 'Every marble and granite slab is numbered, measured and photographed individually.' },
    { title: 'Quantities worked out', body: 'The tile calculator turns room sizes into boxes, with cutting wastage included.' },
    { title: 'Live stock', body: 'Availability comes straight from our warehouse, so what you see is what we have.' },
    { title: 'Help with projects', body: 'Bring your list and drawings and we will go through the whole job with you.' }] },
  { id: 'google', type: 'google', title: 'What people say on Google' },
  { id: 'reviews', type: 'reviews', title: 'From our customers' },
  { id: 'brands', type: 'brands', title: 'Brands we stock', ctaLabel: 'All brands', ctaHref: '/brands' },
  { id: 'visit', type: 'visit', title: 'Bring your floor plan', body: 'Compare full-size slabs and tiles in person, or send us your measurements.', ctaLabel: 'Contact us', ctaHref: '/contact', cta2Label: 'Visit the showroom', cta2Href: '/showroom' },
]
const page = (title: string, intro = '') => z.object({ title: text(title, 120), intro: text(intro, 400) }).prefault({})
/** Every value here is editable in Admin > Settings or Admin > Edit website. Empty contact fields are hidden on the website. */
export const settingsSchema = z.object({
  /** On: visitors can only look. Cart, orders, quotations and customer accounts are refused by the API, not just hidden. */
  shop: z.object({ viewOnly: z.boolean().default(true) }).prefault({}),
  business: z.object({
    name: text('Radhe Marble', 80), /** The name in Hindi, as on Google. */ altName: text('राधे मार्बल', 80), tagline: text('Marble, granite, tiles and bath fittings in Belthara Road', 160), /** Shown beside the phone number. */ contactPerson: text('Amit', 80), phone: text('+91 96480 12740'), whatsapp: text('+91 96480 12740'), email: text(),
    address: text('Tahsil Road, Belthara Road, Belthara, Uttar Pradesh 221715'), city: text('Belthara Road', 80), state: text('Uttar Pradesh', 80), pincode: text('221715', 10),
    hours: text(), gstin: text('09CWPPG8120C1ZK'), mapUrl: text('https://www.google.com/maps?cid=2351035105276257909').refine((v) => !v || v.startsWith('https://'), 'Use an https link'),
  }).prefault({}),
  checkout: z.object({
    codEnabled: z.boolean().default(true), manualEnabled: z.boolean().default(false), manualInstructions: text('', 1000),
    onlineEnabled: z.boolean().default(false),
    deliveryCharge: z.coerce.number().min(0).default(0), freeDeliveryAbove: z.coerce.number().min(0).default(0),
    pricesIncludeTax: z.boolean().default(false),
  }).prefault({}),
  /** Search engines. Empty titles are written from the shop name and town. */
  seo: z.object({ homeTitle: text('', 70), homeDescription: text('', 200), verification: text('', 120).transform((v) => v.match(/content=["']([^"']+)/)?.[1] ?? v).pipe(z.string().regex(/^[\w-]*$/, 'Paste the code Google gives you')) }).prefault({}),
  /** Google's ID for the shop's listing. */
  google: z.object({ placeId: text('', 200).pipe(z.string().regex(/^[\w-]*$/, 'Enter a valid place ID')) }).prefault({}),
  /** Bakaya: reminders and credit terms. Never sent to the public website. */
  dues: duesSettings,
  quotation: z.object({ allowGuests: z.boolean().default(true), defaultTerms: text('Prices are valid until the date shown. Natural stone varies in tone and veining; please approve slabs before dispatch.', 3000), validityDays: z.coerce.number().int().min(1).max(365).default(15) }).prefault({}),
  home: z.object({
    announcement: text('See every slab and tile we have in stock', 160), newsletterEnabled: z.boolean().default(true),
    sections: z.array(sectionSchema).max(30).prefault(DEFAULT_SECTIONS),
  }).prefault({}),
  pages: z.object({
    about: text('', 10000), privacy: text('', 30000), terms: text('', 30000),
    faq: z.array(z.object({ q: text('', 200), a: text('', 2000) })).max(40).default([]),
  }).prefault({}),
  site: z.object({
    logoId: imageId,
    /** Category slugs, in menu order. */
    nav: z.array(z.string().max(120)).max(8).default(['tiles', 'marble', 'granite', 'natural-stones', 'bathroom', 'kitchen']),
    hero: z.object({ secondLabel: text('Calculate tiles', 60), secondHref: hrefSchema.default('/calculator'), tiles: z.array(z.string().max(120)).max(3).default(['marble', 'tiles', 'granite']) }).prefault({}),
    pageText: z.object({
      categories: page('Shop by category', 'Tile, stone, bathroom and plumbing, all from one stock list.'), products: page('All products'), brands: page('Brands', 'The makers behind what we stock.'),
      calculator: page('Tile calculator', 'Enter the room and the tile. We add cutting wastage and round up to whole boxes.'), showroom: page('The showroom', 'See full slabs in daylight, lay tiles side by side and take samples home.'),
      contact: page('Contact', 'Ask about stock, sizes, prices or samples.'), about: page('About us'), faq: page('Questions'), privacy: page('Privacy policy'), terms: page('Terms and conditions'),
    }).prefault({}),
    product: z.object({ askLabel: text('Ask about this', 40), slabsTitle: text('Slabs in stock', 120), slabsBody: text('Every slab is numbered, measured and photographed. Tap one to see it larger.', 400), calculatorTitle: text('How many boxes?', 120), relatedTitle: text('You may also like', 120) }).prefault({}),
    footer: z.object({
      newsletterTitle: text('New stone and tile arrivals by email', 120),
      columns: z.array(z.object({ title: text('', 40), links: z.array(z.object({ label: text('', 60), href: hrefSchema })).max(10).default([]) })).max(4).prefault([
        { title: 'Shop', links: [['Tiles', '/category/tiles'], ['Marble', '/category/marble'], ['Granite', '/category/granite'], ['Bathroom', '/category/bathroom'], ['Plumbing', '/category/plumbing'], ['Brands', '/brands']].map(([label, href]) => ({ label, href })) },
        { title: 'Plan', links: [['Tile calculator', '/calculator'], ['Request a quotation', '/quotation'], ['Showroom', '/showroom'], ['Questions', '/faq']].map(([label, href]) => ({ label, href })) },
        { title: 'Company', links: [['About us', '/about'], ['Contact', '/contact'], ['Privacy policy', '/privacy'], ['Terms and conditions', '/terms']].map(([label, href]) => ({ label, href })) },
      ]),
    }).prefault({}),
  }).prefault({}),
})
export type Settings = z.infer<typeof settingsSchema>
