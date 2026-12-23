import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { csp, isPage, renderPage, securityHeaders } from './edge/worker.js'

/** Cloudflare Pages reads these from the build output. */
const cloudflare = (api: string, site: string): Plugin => ({
  name: 'cloudflare-files', apply: 'build',
  generateBundle() {
    const file = (fileName: string, source: string) => this.emitFile({ type: 'asset', fileName, source })
    file('_headers', `/*\n${Object.entries(securityHeaders(api)).map(([k, v]) => `  ${k}: ${v}\n`).join('')}/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`)
    // The worker answers for pages; files are served directly.
    file('_worker.js', readFileSync(new URL('./edge/worker.js', import.meta.url), 'utf8'))
    file('_routes.json', JSON.stringify({ version: 1, include: ['/*'], exclude: ['/assets/*', '/demo/*', '/favicon.svg', '/robots.txt', ...(api ? ['/api/*'] : [])] }))
    file('robots.txt', `User-agent: *\n${['admin', 'account', 'cart', 'checkout', 'search'].map((p) => `Disallow: /${p}\n`).join('')}${site || api ? `\nSitemap: ${site || api}/sitemap.xml\n` : ''}`)
  },
})
/** Preview serves pages through the same code as Cloudflare, so the tests cover it. */
const pages = (api: string): Plugin => ({
  name: 'edge-pages',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      if (req.method !== 'GET' || !isPage(path) || !(req.headers.accept ?? '').includes('text/html')) return next()
      const shell = readFileSync(`${server.config.root}/${server.config.build.outDir}/index.html`, 'utf8')
      void renderPage(path, shell, api).then((p) => { res.writeHead(p.status, { ...securityHeaders(''), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(p.html) }, next)
    })
  },
})
export default defineConfig(({ mode }) => {
  const e = loadEnv(mode, process.cwd(), 'VITE_'), api = (e.VITE_API_URL ?? '').replace(/\/$/, ''), target = process.env.API_URL ?? 'http://localhost:4000'
  return {
    plugins: [react(), tailwindcss(), cloudflare(api, (e.VITE_SITE_URL ?? '').replace(/\/$/, '')), pages(target)],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // Same-origin in development, so the session cookie behaves as in production.
    server: { port: 5173, strictPort: true, proxy: { '/api': target, '/sitemap.xml': target } },
    // The end-to-end tests run against preview, so they also prove the content security policy.
    preview: { headers: { 'Content-Security-Policy': csp(api) }, proxy: { '/api': target, '/sitemap.xml': target } },
  }
})
