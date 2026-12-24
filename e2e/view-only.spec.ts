import { expect, test } from '@playwright/test'
test.describe.configure({ mode: 'serial' })
test('staff switch the shop to view only', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: 'test-results/admin.json' }), p = await c.newPage(), nav = p.getByRole('navigation', { name: 'Admin' })
  await p.goto('/admin/settings'); await expect(nav.getByRole('link', { name: 'Orders' })).toBeVisible()
  await p.getByRole('checkbox', { name: /View only/ }).check(); await p.getByRole('button', { name: 'Save settings' }).click(); await expect(p.getByText('Settings saved')).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Orders' })).toHaveCount(0); await expect(nav.getByRole('link', { name: 'Products' })).toBeVisible(); await expect(nav.getByRole('link', { name: 'Inventory' })).toBeVisible()
  await p.goto('/admin/dashboard'); await expect(p.getByText('Needs restocking')).toBeVisible(); await expect(p.getByText('Total sales')).toHaveCount(0)
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/view_dashboard.png`, fullPage: true }); await c.close()
})
for (const width of [320, 390, 768, 1440]) test(`visitors can only look at ${width}px`, async ({ browser }) => {
  const m = width < 768, c = await browser.newContext({ viewport: { width, height: m ? 844 : 900 }, isMobile: m, hasTouch: m, reducedMotion: 'reduce' }), p = await c.newPage(), bad: string[] = []; let at = ''
  p.on('console', (x) => { if (x.type() === 'error' && !/images\.unsplash/.test(x.location().url)) bad.push(`${at} logged ${x.text().slice(0, 160)}`) })
  for (at of ['/', '/category/tiles', '/product/calacatta-oro', '/product/terracotta-quarry', '/calculator', '/contact', '/showroom', '/cart', '/quotation', '/register', '/login']) {
    await p.goto(at); await p.locator('h1').first().waitFor(); await p.waitForLoadState('networkidle')
    const wide = await p.evaluate((w) => document.documentElement.scrollWidth - w, width); if (wide > 0) bad.push(`${at} is ${wide}px too wide`)
    const found = await p.locator('button, a').evaluateAll((els) => els.map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.textContent}`).filter((t) => /admin|cart|checkout|quotation|wishlist|create an account|place order|sign in to|^\s*quote/i.test(t) && t.trim() !== 'Super admin')); if (found.length) bad.push(`${at} still offers ${found.join(', ')}`)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/view_${width}${at.replace(/\W+/g, '_')}.png`, fullPage: true })
  }
  await c.close(); expect(bad).toEqual([])
})
for (const width of [320, 1440]) test(`visitors can call and WhatsApp the shop at ${width}px`, async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), p = await c.newPage(), foot = p.getByRole('contentinfo'); await p.goto('/product/terracotta-quarry')
  const ask = new URL((await p.getByRole('link', { name: 'Ask about this on WhatsApp' }).getAttribute('href'))!); expect(ask.origin + ask.pathname).toBe('https://wa.me/919648012740'); expect(ask.searchParams.get('text')).toContain('Terracotta Quarry'); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/ask_${width}.png` })
  await expect(foot.getByRole('link', { name: '+91 96480 12740 (Amit)' })).toHaveAttribute('href', 'tel:+919648012740'); await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(900)
  const a = (await p.getByRole('link', { name: 'Chat on WhatsApp' }).boundingBox())!, b = (await foot.getByRole('link', { name: 'Super admin' }).boundingBox())!; expect(a.x >= b.x + b.width || a.y >= b.y + b.height || b.y >= a.y + a.height).toBe(true); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/end_${width}.png` })
  await p.goto('/contact'); await expect(p.getByRole('main').getByRole('link', { name: '+91 96480 12740' })).toBeVisible(); await expect(p.getByRole('link', { name: 'Start a chat' })).toHaveAttribute('href', 'https://wa.me/919648012740'); await c.close()
})
test('asking about a product carries its name to the contact form', async ({ page }) => {
  await page.goto('/contact?about=Terracotta%20Quarry'); await expect(page.getByLabel('Message')).toHaveValue(/Terracotta Quarry/)
})
for (const width of [390, 1440]) test(`the admin link is in the footer, and in the header for staff only, at ${width}px`, async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), p = await c.newPage(); await p.goto('/')
  if (width < 1024) await p.getByRole('button', { name: 'Open menu' }).click()
  const at = width < 1024 ? p.getByRole('dialog') : p.getByRole('banner'); await at.getByRole('link', { name: 'Marble', exact: true }).first().waitFor(); await expect(at.getByRole('link', { name: /admin/i })).toHaveCount(0)
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/menu_${width}.png` })
  await p.goto('/'); const foot = p.getByRole('contentinfo').getByRole('link', { name: 'Super admin' }); await foot.scrollIntoViewIfNeeded(); expect((await foot.boundingBox())!.height).toBeGreaterThanOrEqual(44); if (process.env.SHOTS) { await p.waitForTimeout(900); await p.screenshot({ path: `${process.env.SHOTS}/footer_${width}.png` }) } await foot.click(); await expect(p).toHaveURL(/\/login/)
  await p.getByLabel('Email').fill(process.env.E2E_EMAIL!); await p.getByLabel('Password').fill(process.env.E2E_PASSWORD!); await p.getByRole('button', { name: 'Sign in' }).click()
  await expect(p).toHaveURL(/\/admin/); await p.goto('/')
  if (width < 1024) await p.getByRole('button', { name: 'Open menu' }).click(); await expect(at.getByRole('link', { name: 'Admin panel' })).toBeVisible(); await c.close()
})
// Found by trying the shop as customers: each of these once lost somebody.
test('Back closes a photo and stays on the product, and a slab link opens that slab', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), p = await c.newPage(); await p.goto('/category/marble'); await p.locator('main article h3 a[href="/product/calacatta-oro"]').click(); await expect(p).toHaveURL(/\/product\//); const path = new URL(p.url()).pathname
  const slabs = p.getByRole('button', { name: /^(View|Enlarge) slab/ }); await slabs.nth(1).click(); await expect(p.getByRole('dialog')).toBeVisible(); await p.goBack()
  await expect(p.getByRole('dialog')).toHaveCount(0); expect(new URL(p.url()).pathname).toBe(path); await expect(p).toHaveURL(/slab=/)
  const ask = async () => new URL((await p.getByRole('main').getByRole('link', { name: /WhatsApp/ }).first().getAttribute('href'))!).searchParams.get('text'), before = await ask(); await p.goto(p.url()); await p.locator('h1').waitFor(); await expect.poll(ask).toBe(before); await c.close()
})
test('search is ready to type in, and closing it returns the focus', async ({ page }) => {
  await page.goto('/'); const open = page.getByRole('banner').getByRole('button', { name: 'Search' }); await open.click(); await expect(page.getByRole('dialog').getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Escape'); await expect(open).toBeFocused(); await open.click(); await page.keyboard.type('green'); await page.keyboard.press('Enter'); await expect(page).toHaveURL(/q=green/)
})
test('a known area works in the calculator, and typing replaces the filled-in size', async ({ page }) => {
  await page.goto('/calculator'); await page.getByLabel('Room length').click(); await page.keyboard.type('20'); await expect(page.getByLabel('Room length')).toHaveValue('20')
  await page.getByRole('button', { name: 'I know the area' }).click(); await page.getByLabel('Area in square feet').fill('850'); await expect(page.getByRole('main')).toContainText(/61\s*boxes/)
})
test('a second tap in the filter sheet never clears the choice', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), p = await c.newPage(); await p.goto('/category/tiles'); await p.locator('main article').first().waitFor()
  await p.getByRole('button', { name: /^Filter/ }).click(); const d = p.getByRole('dialog'), show = d.getByRole('button', { name: /^(Show \d+ products?|Updating)/ }); await expect.poll(async () => (await show.boundingBox())!.y).toBeLessThan(740); await p.waitForTimeout(300); const at = (await show.boundingBox())!
  await d.locator('label:has(input[type=checkbox])').first().click(); await expect(d.getByRole('checkbox').first()).toBeChecked(); await p.waitForTimeout(700); const now = (await show.boundingBox())!; expect([now.x, now.y, now.width]).toEqual([at.x, at.y, at.width])
  await show.click(); await expect(d).toHaveCount(0); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(360); await c.close()
})
test('losing a decoration does not lose the page', async ({ page }) => {
  await page.route(/assets\/(TextPressure|TechText|wdth)/, (r) => r.abort()); await page.goto('/'); await page.locator('h1').waitFor(); await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(1200)
  await expect(page.locator('h1')).toHaveCount(1); await expect(page.getByText(/hit a problem|new version/)).toHaveCount(0)
})
