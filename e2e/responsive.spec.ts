import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440]
const SHOP = ['/', '/categories', '/category/tiles', '/products?q=marble', '/product/:slug', '/product/calacatta-oro', '/calculator', '/cart', '/quotation', '/about', '/contact', '/faq', '/login', '/register', '/nope']
const MINE = ['/account', '/account/orders', '/account/orders/:order', '/account/quotations', '/account/addresses', '/wishlist', '/cart', '/checkout']
const ADMIN = ['dashboard', 'products', 'products/new', 'categories', 'brands', 'inventory', 'inventory/new', 'stock-categories', 'stock-counts', 'inventory/:variant', 'slabs', 'stock-movements', 'transfers', 'transfers/new', 'godowns', 'godowns/:godown', 'godowns/:godown?tab=moves', 'sales', 'sales/new', 'sales/:sale', 'dues', 'dues/:due', 'purchases', 'purchases/record', 'purchases/new', 'purchases/:purchase', 'suppliers', 'orders', 'orders/:order', 'quotations', 'quotations/:quote', 'customers', 'enquiries', 'media', 'collections', 'banners', 'reviews', 'reports', 'users', 'roles', 'settings', 'website', 'website?tab=pages', 'website?tab=frame', 'audit-logs', 'account'].map((p) => `/admin/${p}`)
const SETS: [string, string[], string?][] = [['shop', SHOP], ['account', MINE, 'test-results/customer.json'], ['admin stock', ADMIN.slice(0, 16), 'test-results/admin.json'], ['admin sales and purchases', ADMIN.slice(16, 31), 'test-results/admin.json'], ['admin records and settings', ADMIN.slice(31), 'test-results/admin.json']]
for (const width of WIDTHS) for (const [name, paths, storageState] of SETS) test(`${name} fits ${width}px`, async ({ browser }) => {
  test.setTimeout(150_000)
  const ids = JSON.parse(readFileSync('test-results/ids.json', 'utf8')) as Record<string, string>, m = width < 768, c = await browser.newContext({ viewport: { width, height: m ? 844 : 900 }, isMobile: m, hasTouch: m, storageState, reducedMotion: 'reduce' }), p = await c.newPage(), bad: string[] = []; let at = ''
  p.on('pageerror', (e) => bad.push(`${at} threw ${e.message}`)); p.on('console', (x) => { if (x.type() === 'error' && !(at === '/nope') && !/images\.unsplash/.test(x.location().url)) bad.push(`${at} logged ${x.text().slice(0, 200)}`) })
  for (const path of paths) {
    at = path.replace(/:(\w+)/, (_, k) => ids[k]!); await p.goto(at, { waitUntil: 'load' }); await p.locator('h1').first().waitFor(); await p.waitForLoadState('networkidle')
    const r = await p.evaluate((w) => {
      const wide = document.documentElement.scrollWidth - w, seen = (e: Element) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
      // Links inside a sentence are exempt, as in WCAG 2.5.8.
      const small = w > 767 ? [] : [...document.querySelectorAll('button, select, a, input:not([type=checkbox]):not([type=radio]):not([type=file])')].filter((e) => seen(e) && getComputedStyle(e).display !== 'inline' && !e.closest('.sr-only') && !e.className.toString().includes('sr-only') && e.getBoundingClientRect().height < 39.5).map((e) => `${e.tagName} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 30)}" ${Math.round(e.getBoundingClientRect().height)}px`)
      const unnamed = [...document.querySelectorAll('button, a, input, select, textarea')].filter((e) => seen(e) && !(e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent?.trim() || (e as HTMLInputElement).labels?.length || e.querySelector('img[alt]:not([alt=""])'))).map((e) => e.outerHTML.slice(0, 90))
      return { wide, small, unnamed, noAlt: document.querySelectorAll('img:not([alt])').length, broken: /undefined|NaN|\[object/.test(document.body.innerText) }
    }, width)
    if (r.wide > 0) bad.push(`${at} is ${r.wide}px too wide`); if (r.small.length) bad.push(`${at} small targets: ${[...new Set(r.small)].slice(0, 5).join('; ')}`); if (r.unnamed.length) bad.push(`${at} unnamed: ${r.unnamed[0]}`); if (r.noAlt) bad.push(`${at} has images without alt`); if (r.broken) bad.push(`${at} shows a broken value`)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${width}${at.replace(/\W+/g, '_').slice(0, 40)}.png`, fullPage: true })
  }
  await c.close(); expect(bad).toEqual([])
})
