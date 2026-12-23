// node tools/shot.mjs <outDir> <width> <path...>   full-page screenshots plus an overflow and error report
import { chromium } from '@playwright/test'
const [,, out, w, ...paths] = process.argv, b = await chromium.launch({ channel: 'chrome' })
await Promise.all(paths.map(async (path) => {
  const c = await b.newContext({ viewport: { width: +w, height: +w < 768 ? 844 : 900 }, reducedMotion: 'reduce', isMobile: +w < 768, hasTouch: +w < 768 }), p = await c.newPage(), errs = []
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 160))); p.on('pageerror', (e) => errs.push(e.message))
  await p.goto('http://localhost:5173' + path, { waitUntil: 'networkidle' })
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)) } scrollTo(0, 0) }); await p.waitForLoadState('networkidle')
  const over = await p.evaluate((W) => { const wide = document.documentElement.scrollWidth - W; if (wide <= 0) return 0
    const inside = (e) => { for (let x = e.parentElement; x; x = x.parentElement) if (getComputedStyle(x).overflowX !== 'visible') return true; return false }
    return [wide, ...[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > W + 1 && !inside(e)).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`)] }, +w)
  await p.screenshot({ path: `${out}/${w}${path.replace(/\W+/g, '_')}.png`, fullPage: true }); console.log(w, path, 'overflow', over, errs.length ? errs : 'no errors')
}))
await b.close()
