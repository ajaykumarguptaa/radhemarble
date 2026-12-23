import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
for (const width of [390, 1440]) test(`staff use the advanced tools at ${width}px`, async ({ browser }) => {
  const m = width < 768, size = { viewport: { width, height: 900 }, reducedMotion: 'reduce' as const }, c = await browser.newContext({ ...size, isMobile: m, hasTouch: m, storageState: 'test-results/admin.json', acceptDownloads: true }), p = await c.newPage(), g = await (await browser.newContext(size)).newPage(), who = `Asha ${width}`, bad: string[] = []
  p.on('console', (x) => { if (x.type() === 'error' && !/images\.unsplash/.test(x.location().url)) bad.push(x.text().slice(0, 200)) })
  const shot = async (n: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/tools_${n}_${width}.png`, fullPage: n !== 'find' }) }, wide = async () => expect(await p.evaluate((w) => document.documentElement.scrollWidth - w, width)).toBeLessThanOrEqual(0)
  // A visitor looks around, and searches for something the shop does not have.
  const seen = g.waitForResponse((r) => r.url().includes('/track') && r.request().postData()!.includes('product')); await g.goto('/product/terracotta-quarry'); expect((await seen).status()).toBe(204)
  const sought = g.waitForResponse((r) => r.url().includes('/track') && r.request().postData()!.includes('search')); await g.goto(`/search?q=pink+onyx+${width}`); expect((await sought).status()).toBe(204)
  expect((await g.request.post('/api/v1/contact', { headers: { 'x-requested-with': 'showroom' }, data: { name: who, phone: '9876543210', message: 'Need marble for a lobby' } })).status()).toBe(204)
  await p.goto('/admin/dashboard'); await expect(p.getByText('Terracotta Quarry').first()).toBeVisible(); await expect(p.getByText(`pink onyx ${width}`)).toBeVisible(); await expect(p.getByText('Nothing found').first()).toBeVisible(); await wide(); await shot('dashboard')
  // Quick find, by keyboard.
  if (m) await p.getByRole('button', { name: 'Find anything' }).click(); else await p.keyboard.press('Control+k')
  await p.getByRole('combobox', { name: /Find products/ }).fill('calacatta'); await expect(p.getByRole('option', { name: /Calacatta Oro.*Product/ }).first()).toBeVisible(); await shot('find'); await p.keyboard.press('Enter'); await expect(p).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}/)
  // Copy, then change both copies' status in one go.
  await p.getByRole('button', { name: 'Duplicate' }).click(); await expect(p.getByRole('heading', { name: 'Calacatta Oro (copy)' })).toBeVisible()
  await p.goto('/admin/products?status=draft'); await p.getByRole('checkbox', { name: 'Select Calacatta Oro (copy)' }).filter({ visible: true }).first().check(); await wide(); await shot('selected')
  await p.getByRole('button', { name: 'Change selected' }).click(); await p.getByLabel('New status').selectOption('archived'); await p.getByRole('button', { name: 'Change 1 product' }).click(); await expect(p.getByText('1 product updated')).toBeVisible(); await expect(p.getByText('Calacatta Oro (copy)').filter({ visible: true })).toHaveCount(0)
  // Round trip through a spreadsheet.
  await p.goto('/admin/products'); await p.getByRole('button', { name: 'Spreadsheet' }).click(); const down = p.waitForEvent('download'); await p.getByRole('button', { name: 'Download spreadsheet' }).click()
  const lines = readFileSync(await (await down).path(), 'utf8').split('\r\n'), at = lines.findIndex((l) => l.startsWith('"Terracotta Quarry"')), cells = lines[at]!.split('","'), price = lines[0]!.replace('\ufeff', '').split('","').findIndex((h) => h.replace(/"/g, '') === 'Price'); expect(at).toBeGreaterThan(0)
  const to = `${90 + width / 10}.00`; cells[price] = to; const file = [lines[0], cells.join('","'), lines[at]!.replace(/"[^"]*"/g, '"wrong"')].join('\r\n')
  await p.locator('input[accept*=csv]').setInputFiles({ name: 'prices.csv', mimeType: 'text/csv', buffer: Buffer.from(file) }); await expect(p.getByText('No product has this SKU')).toBeVisible(); await expect(p.getByText(to)).toBeVisible(); await shot('import'); await p.getByRole('button', { name: 'Apply 1 change' }).click(); await expect(p.getByText('Products updated')).toBeVisible()
  await g.goto('/product/terracotta-quarry'); await expect(g.getByText(`₹${Number(to)}`).first()).toBeVisible()
  // Enquiries: filter, note, WhatsApp, done.
  await p.goto(`/admin/enquiries?status=open&q=${who}`); await expect(p.getByRole('link', { name: 'WhatsApp' }).filter({ visible: true })).toHaveAttribute('href', /wa\.me\/919876543210/)
  await p.getByRole('button', { name: 'Add note' }).filter({ visible: true }).click(); await p.getByRole('textbox', { name: 'Note' }).fill('Call on Monday'); await p.getByRole('button', { name: 'Save note' }).click(); await expect(p.getByText('Call on Monday').filter({ visible: true })).toBeVisible(); await wide(); await shot('enquiry')
  await p.getByRole('button', { name: 'Mark handled' }).filter({ visible: true }).click(); await expect(p.getByText('No messages found')).toBeVisible()
  await p.goto('/admin/reports'); await p.getByRole('combobox', { name: 'Report' }).selectOption('searches'); await expect(p.getByText(`pink onyx ${width}`)).toBeVisible(); await wide()
  await c.close(); expect(bad).toEqual([])
})
