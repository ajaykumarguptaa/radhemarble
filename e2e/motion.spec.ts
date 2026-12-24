import { expect, test, type Browser, type Page } from '@playwright/test'
/** The other suites ask for reduced motion. This one runs with the animation on. */
const open = async (browser: Browser, width: number, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') => {
  const m = width < 768, c = await browser.newContext({ viewport: { width, height: m ? 844 : 900 }, isMobile: m, hasTouch: m, reducedMotion }), p = await c.newPage(), errors: string[] = []
  p.on('console', (x) => { if (x.type() === 'error' && !/images\.unsplash|ERR_FAILED/.test(x.location().url + x.text())) errors.push(x.text().slice(0, 200)) }); p.on('pageerror', (e) => errors.push(e.message))
  return { c, p, errors }
}
/** Down the page a step at a time, as a reader would. */
const read = async (p: Page, width: number) => { for (let i = 0; i < 80; i++) { if (width < 768) await p.evaluate(() => scrollBy(0, 320)); else await p.mouse.wheel(0, 320); await p.waitForTimeout(110); if (await p.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)) break } await p.waitForTimeout(1800) }
const unfinished = (p: Page) => p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main :is(h1, h2, h3, p, li, dt, dd, blockquote, article)')].filter((e) => { for (let n: HTMLElement | null = e; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) < .55 || n.hasAttribute('data-motion')) return true; return !!e.querySelector('.split-line') }).map((e) => e.textContent!.slice(0, 50)))

for (const width of [320, 390, 768, 1440]) test(`the homepage animates and settles at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width)
  await p.addInitScript(() => { const w = window as any; w.cls = 0; w.splits = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) w.cls += e.value }).observe({ type: 'layout-shift', buffered: true }); new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if ((n as Element).querySelector?.('.split-line') || (n as Element).classList?.contains('split-line') || (n as Element).classList?.contains('split-line-mask')) w.splits++ }).observe(document, { childList: true, subtree: true }) })
  await p.goto('/'); const h1 = p.getByRole('heading', { level: 1 }); await expect(h1).toBeVisible(); const name = (await h1.textContent())!
  if (process.env.SHOTS) for (const t of [0, 250, 250, 1400]) { await p.waitForTimeout(t); await p.screenshot({ path: `${process.env.SHOTS}/hero_${width}_${Date.now()}.png` }) } else await p.waitForTimeout(1900)
  const before = await h1.evaluate((e) => e.innerHTML); expect(before).not.toContain('split-'); expect(name.length).toBeGreaterThan(5)
  await read(p, width); expect(await p.evaluate(() => (window as any).splits)).toBeGreaterThan(2)
  expect(await unfinished(p)).toEqual([]); expect(await p.evaluate((w) => document.documentElement.scrollWidth - w, width)).toBeLessThanOrEqual(0)
  expect((await p.getByRole('banner').boundingBox())!.y).toBeCloseTo(0, 0); expect(await p.evaluate(() => (window as any).cls)).toBeLessThan(.1)
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/home_${width}.png`, fullPage: true })
  await c.close(); expect(errors).toEqual([])
})
for (const width of [390, 1440]) test(`pages open at the top and go back to where they were at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width); await p.goto('/category/tiles'); const card = p.locator('main article').nth(4); await card.waitFor(); await p.waitForTimeout(1200)
  if (width < 768) await p.evaluate(() => scrollTo(0, 500)); else { await p.mouse.move(700, 500); await p.mouse.wheel(0, 500) } await p.waitForTimeout(1000)
  const at = await p.evaluate(() => scrollY); expect(at).toBeGreaterThan(200)
  // Leave while the wheel is still coasting.
  if (width >= 768) await p.mouse.wheel(0, 120); await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main article h3 a')].find((a) => a.getBoundingClientRect().top > 200)!.click()); await expect(p).toHaveURL(/\/product\//); await p.getByRole('heading', { level: 1 }).waitFor(); await p.waitForTimeout(700)
  expect(await p.evaluate(() => scrollY)).toBeLessThan(5); await p.goBack(); await card.waitFor(); await p.waitForTimeout(900); expect(Math.abs((await p.evaluate(() => scrollY)) - at)).toBeLessThan(200)
  await c.close(); expect(errors).toEqual([])
})
test('the wheel is eased, and a dialog scrolls instead of the page', async ({ browser }) => {
  const { c, p } = await open(browser, 1000); await p.setViewportSize({ width: 1000, height: 420 }); await p.goto('/'); await p.waitForTimeout(2000); await p.mouse.move(500, 200)
  await p.mouse.wheel(0, 600); await p.waitForTimeout(90); const early = await p.evaluate(() => scrollY); await p.waitForTimeout(1500); const late = await p.evaluate(() => scrollY); expect(early).toBeLessThan(late - 30); expect(late).toBeGreaterThan(500)
  const at = (await p.getByRole('button', { name: 'Open menu' }).boundingBox())!; await p.mouse.click(at.x + 10, at.y + 10); const box = p.getByRole('dialog').locator('.overflow-y-auto'); await box.waitFor(); await p.waitForTimeout(400); expect(await p.evaluate(() => scrollY)).toBeCloseTo(late, 0); await p.mouse.move(150, 250); await p.mouse.wheel(0, 200); await p.waitForTimeout(500)
  expect(await box.evaluate((e) => e.scrollTop)).toBeGreaterThan(50); expect(await p.evaluate(() => scrollY)).toBeCloseTo(late, 0); await c.close()
})
test('reduced motion shows everything at once and never loads the engine', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'), files: string[] = []; p.on('request', (r) => files.push(r.url())); await p.goto('/'); await p.getByRole('heading', { level: 1 }).waitFor(); await p.waitForLoadState('networkidle')
  await expect(p.locator('[data-motion]')).toHaveCount(0); expect(files.filter((f) => /assets\/engine/.test(f))).toEqual([]); await c.close()
})
test('if the engine cannot load, the text still appears', async ({ browser }) => {
  const { c, p } = await open(browser, 390); await p.route(/assets\/engine/, (r) => r.abort()); await p.goto('/'); await p.getByRole('heading', { level: 1 }).waitFor(); await p.waitForTimeout(2000); await expect(p.locator('h1')).not.toHaveAttribute('data-motion'); await expect(p.locator('h1')).toHaveCSS('opacity', '1'); await c.close()
})
test('a card leans towards the mouse, returns to rest and still opens', async ({ browser }) => {
  const { c, p, errors } = await open(browser, 1440); await p.goto('/category/tiles'); const card = p.locator('main article').nth(1), photo = card.locator('.card-photo'); await photo.waitFor(); await p.waitForTimeout(2600)
  const lean = () => photo.evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return Math.abs(m.m13) + Math.abs(m.m23) }), b = (await photo.boundingBox())!
  expect(await lean()).toBeLessThan(.001); await p.mouse.move(b.x + b.width * .5, b.y + b.height * .5); await p.waitForTimeout(500); await p.mouse.move(b.x + b.width * .9, b.y + b.height * .1, { steps: 6 }); await p.waitForTimeout(900)
  const subtleLean = await lean(); expect(subtleLean).toBeGreaterThan(.015); expect(subtleLean).toBeLessThan(.08); await expect(photo.locator('.card-light')).toHaveCSS('opacity', '0.35'); expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/card_hover.png` })
  await p.mouse.move(5, 300); await p.waitForTimeout(1100); expect(await lean()).toBeLessThan(.002)
  await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await expect(p).toHaveURL(/\/product\//); await c.close(); expect(errors).toEqual([])
})
test('on a phone cards unveil and never tilt', async ({ browser }) => {
  const { c, p, errors } = await open(browser, 390); await p.goto('/category/tiles'); const cards = p.locator('main article'); await cards.first().waitFor(); await p.waitForTimeout(250)
  if (process.env.SHOTS) for (let i = 0; i < 3; i++) { await p.screenshot({ path: `${process.env.SHOTS}/unveil_${i}.png` }); await p.waitForTimeout(120) }
  await read(p, 390); expect(await unfinished(p)).toEqual([]); expect(await p.locator('.card-photo').evaluateAll((l) => l.filter((e) => getComputedStyle(e).transform !== 'none' || getComputedStyle(e).clipPath !== 'none').length)).toBe(0)
  await p.locator('main article h3 a').last().tap(); await expect(p).toHaveURL(/\/product\//); await c.close(); expect(errors).toEqual([])
})

for (const width of [320, 390, 768, 1440]) test(`the logo comes alive and settles at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width); await p.goto('/category/tiles'); const home = p.getByRole('banner').getByRole('link', { name: 'Radhe Marble home' }), name = home.locator('[data-name]'), box = () => home.boundingBox()
  await expect(name).toBeVisible(); await p.waitForTimeout(1900); expect(await name.innerHTML()).toBe('Radhe Marble'); const before = await box()
  if (width >= 768) await home.hover(); await expect.poll(() => name.evaluate((e) => e.children.length), { timeout: 11_000, intervals: [50] }).toBeGreaterThan(5)
  if (process.env.SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: `${process.env.SHOTS}/logo_${width}.png`, clip: { x: 0, y: 0, width, height: 420 } }) }
  await expect.poll(() => name.innerHTML(), { timeout: 5000 }).toBe('Radhe Marble'); const after = await box(); expect(Math.abs(after!.width - before!.width)).toBeLessThan(1); expect(await p.evaluate((w) => document.documentElement.scrollWidth - w, width)).toBeLessThanOrEqual(0); await c.close(); expect(errors).toEqual([])
})
test('the logo keeps still for people who ask for less motion', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'); await p.goto('/'); const name = p.getByRole('banner').locator('[data-name]'); await expect(name).toBeVisible(); await name.hover(); await p.waitForTimeout(800); expect(await name.evaluate((e) => e.children.length)).toBe(0); await c.close()
})

for (const width of [320, 390, 768, 1440]) test(`the large names fit and respond at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width); await p.goto('/'); const tech = p.locator('main').getByRole('img', { name: 'Radhe Marble', exact: true }), foot = p.getByRole('contentinfo').getByRole('img', { name: 'Radhe Marble', exact: true })
  const ink = () => tech.locator('canvas').evaluate((e: HTMLCanvasElement) => { const d = e.getContext('2d')!.getImageData(0, 0, e.width, e.height).data; let n = 0, h = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) { n++; h = (h * 31 + i) | 0 } return { n, h } })
  await tech.scrollIntoViewIfNeeded(); await p.waitForTimeout(3200); const a = await ink(); expect(a.n).toBeGreaterThan(500); const b = (await tech.boundingBox())!; if (width < 768) await p.touchscreen.tap(b.x + b.width * .3, b.y + b.height / 2); else await p.mouse.click(b.x + b.width * .3, b.y + b.height / 2); await p.waitForTimeout(150); expect((await ink()).h).not.toBe(a.h); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/tech_${width}.png` })
  await foot.scrollIntoViewIfNeeded(); await p.waitForTimeout(1200); const look = () => foot.evaluate((e) => ({ font: getComputedStyle(e).fontFamily, over: Math.max(...[...e.children].map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right, set: [...e.children].map((x) => (x as HTMLElement).style.fontVariationSettings).join() })), one = await look(); await p.waitForTimeout(500); const two = await look()
  expect(await p.evaluate(() => document.fonts.check("40px 'Roboto Flex Variable'"))).toBe(true); expect(one.set).not.toBe(two.set); expect(Math.max(one.over, two.over)).toBeLessThanOrEqual(2); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/pressure_${width}.png` })
  expect(await p.evaluate((w) => document.documentElement.scrollWidth - w, width)).toBeLessThanOrEqual(0); await c.close(); expect(errors).toEqual([])
})
test('the large names keep still for people who ask for less motion', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'); await p.goto('/'); const foot = p.getByRole('contentinfo').getByRole('img', { name: 'Radhe Marble', exact: true }); await foot.scrollIntoViewIfNeeded(); await p.waitForTimeout(800); const set = () => foot.evaluate((e) => [...e.children].map((x) => (x as HTMLElement).style.fontVariationSettings).join()), one = await set(); await foot.hover(); await p.waitForTimeout(600); expect(await set()).toBe(one); await c.close()
})
for (const width of [390, 1440]) test(`the opening plays on the homepage and its refresh, waits for a slow phone and leaves at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width), splash = p.locator('#splash'), mode = () => p.evaluate(() => document.documentElement.dataset.splash)
  await p.route(/assets\/index-.*\.js/, async (r) => { await new Promise((f) => setTimeout(f, 1800)); await r.continue() })
  await p.goto('/', { waitUntil: 'commit' }); await expect(splash).toBeVisible(); await p.waitForTimeout(1500); expect(await mode()).toBe('full'); await expect(splash.locator('.name')).toHaveText('Radhe Marble'); await expect(splash.locator('.name i').last()).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/)
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/splash_${width}.png` })
  await expect(p.getByRole('heading', { level: 1 })).toBeVisible(); await expect(splash).toHaveCount(0, { timeout: 3000 })
  await p.goto('/category/tiles', { waitUntil: 'commit' }); await expect.poll(mode).toBe('quiet'); await expect(p.locator('main article').first()).toBeVisible(); await expect(splash).toHaveCount(0)
  await p.goto('/'); await expect(splash).toHaveCount(0, { timeout: 8000 }); await p.reload({ waitUntil: 'commit' }); await expect.poll(mode).toBe('full'); await expect(splash).toHaveCount(0, { timeout: 8000 }); await c.close(); expect(errors).toEqual([])
})
test('no opening in the admin, and only a still one for people who ask for less motion', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'); await p.route(/assets\/index-.*\.js/, async (r) => { await new Promise((f) => setTimeout(f, 700)); await r.continue() })
  await p.goto('/admin', { waitUntil: 'commit' }); await p.waitForTimeout(300); await expect(p.locator('#splash')).toBeHidden()
  await p.goto('/', { waitUntil: 'commit' }); await expect.poll(() => p.evaluate(() => document.documentElement.dataset.splash)).toBe('quiet'); await expect(p.getByRole('heading', { level: 1 })).toBeVisible(); await expect(p.locator('#splash')).toHaveCount(0); await c.close()
})
test('the words on a button stay readable under the mouse', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'), bad: string[] = []; let seen = 0
  for (const at of ['/', '/contact', '/calculator', '/product/calacatta-oro', '/product/terracotta-quarry', '/category/tiles', '/showroom', '/nope']) {
    await p.goto(at); await p.locator('h1').first().waitFor(); await p.waitForLoadState('networkidle')
    for (const b of await p.locator('.btn:visible:not(:disabled)').all()) {
      await b.scrollIntoViewIfNeeded(); await b.hover({ force: true }); await p.waitForTimeout(120); seen++
      const r = await b.evaluate((e) => {
        const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!, lum = (col: string) => { x.clearRect(0, 0, 1, 1); x.fillStyle = col; x.fillRect(0, 0, 1, 1); const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data; return { a, l: [r, g, b].map((v) => v! / 255).map((v) => (v <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i]!, 0) } }
        const s = getComputedStyle(e), fill = getComputedStyle(e, '::before'), rises = fill.content !== 'none' && fill.clipPath === 'inset(0px)', back = lum(rises ? fill.backgroundColor : s.backgroundColor), t = lum(s.color).l
        return back.a ? (Math.max(back.l, t) + .05) / (Math.min(back.l, t) + .05) : 21
      }); if (r < 4.5) bad.push(`${at} "${(await b.textContent())!.trim()}" ${r.toFixed(1)}`)
    }
  }
  expect(seen).toBeGreaterThan(12); await c.close(); expect(bad).toEqual([])
})
for (const width of [320, 390, 1440]) test(`the photo ring spins once, then follows arrows, a throw and a swipe at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width), m = width < 768; await p.goto('/'); const ring = p.getByRole('group', { name: 'Seen in place' }), stage = ring.locator('.ring-stage'), next = ring.getByRole('button', { name: 'Next photo' }), said = async () => Number(/Photo (\d+) of/.exec((await ring.getByRole('status').textContent())!)![1])
  const all = Number(/of (\d+)/.exec((await ring.getByRole('status').textContent())!)![1]), angle = () => stage.evaluate((e) => Math.min(...[...e.children].filter((x) => (x as HTMLElement).style.visibility !== 'hidden').map((x) => Math.abs(new DOMMatrix(getComputedStyle(x).transform).m13))))
  await stage.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 250)); await expect.poll(angle, { intervals: [30] }).toBeGreaterThan(.02); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/ring_${width}.png` })
  await p.waitForTimeout(3500); expect(await angle()).toBeLessThan(.001); const one = await said(); await next.click(); await expect.poll(said).toBe((one % all) + 1); expect(await angle()).toBeLessThan(.001); await ring.getByRole('button', { name: 'Previous photo' }).click(); await expect.poll(said).toBe(one)
  const b = (await stage.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2, from = await stage.evaluate(() => scrollY)
  if (m) { const d = await c.newCDPSession(p); for (let i = 0; i < 10; i++) { await d.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: x + 80 - i * 18, y }] }); await p.waitForTimeout(12) } await d.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) } else { await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i < 10; i++) { await p.mouse.move(x - i * 30, y); await p.waitForTimeout(12) } await p.mouse.up() }
  await expect.poll(angle, { intervals: [20] }).toBeGreaterThan(.005); await p.waitForTimeout(3500); expect(await angle()).toBeLessThan(.001); expect(Math.abs((await p.evaluate(() => scrollY)) - from)).toBeLessThan(5)
  if (!m) { const was = await said(); for (let i = 0; i < 12; i++) { await p.mouse.wheel(45, 8); await p.waitForTimeout(16) } await expect.poll(said).not.toBe(was); expect(Math.abs((await p.evaluate(() => scrollY)) - from)).toBeLessThan(5) }
  expect(await p.evaluate((w) => document.documentElement.scrollWidth - w, width)).toBeLessThanOrEqual(0); await c.close(); expect(errors).toEqual([])
})
test('the photo ring stands still for people who ask for less motion, and still turns when asked', async ({ browser }) => {
  const { c, p } = await open(browser, 1440, 'reduce'); await p.goto('/'); const ring = p.getByRole('group', { name: 'Seen in place' }), look = () => ring.locator('.ring-stage').evaluate((e) => [...e.children].map((x) => (x as HTMLElement).style.transform).join()); await ring.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); const a = await look(); await p.waitForTimeout(700); expect(await look()).toBe(a)
  await ring.getByRole('button', { name: 'Next photo' }).click(); await expect(ring.getByRole('status')).toContainText('Photo 2 of'); await c.close()
})
for (const width of [390, 1440]) test(`every row of cards unveils as it comes in, and a fast scroll leaves none blank at ${width}px`, async ({ browser }) => {
  const { c, p, errors } = await open(browser, width); await p.goto('/category/tiles'); const cards = p.locator('main article'); await cards.first().waitFor(); await p.waitForTimeout(1800)
  const last = cards.last(), photo = last.locator('.card-photo'); await p.evaluate(() => { const w = window as any; w.cut = new Set(); const look = () => { document.querySelectorAll('main article').forEach((a, i) => { if (getComputedStyle(a.querySelector('.card-photo')!).clipPath !== 'none') w.cut.add(i) }); requestAnimationFrame(look) }; look() })
  await read(p, width); const cut = await p.evaluate(() => [...(window as any).cut] as number[]), total = await cards.count(); expect(cut).toContain(total - 1); await expect(photo).toHaveCSS('clip-path', 'none'); expect(await unfinished(p)).toEqual([])
  await p.goto('/'); await p.locator('main article').first().waitFor(); await p.waitForTimeout(1500); await p.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await p.waitForTimeout(300); await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await p.waitForTimeout(1800)
  expect(await p.evaluate(() => [...document.querySelectorAll('main [data-motion]')].filter((e) => { const b = e.getBoundingClientRect(); return b.top < innerHeight && b.bottom > 0 }).length)).toBe(0); await c.close(); expect(errors).toEqual([])
})
