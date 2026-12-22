/**
 * Runs on Cloudflare in front of the shop. Every page is sent with its own title, description and
 * business details already in the HTML, so search engines and link previews do not have to run the app first.
 * If the API does not answer, the plain page is sent and the shop still works.
 */
export const csp = (api) => ["default-src 'self'", "img-src 'self' data: blob: https://res.cloudinary.com https://images.unsplash.com https://lh3.googleusercontent.com", `connect-src 'self' ${api}`.trim(), "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ')
export const securityHeaders = (api) => ({ 'Content-Security-Policy': csp(api), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Strict-Transport-Security': 'max-age=31536000', 'Permissions-Policy': 'geolocation=(), microphone=(), camera=()' })
const PRIVATE = /^\/(admin|account|cart|checkout|login|recover|register|wishlist|search|quotation)(\/|$)/
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const isPage = (path) => !path.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(path)

export function inject(html, seo) {
  const m = (k, v, by = 'name') => (v ? `<meta data-seo ${by}="${k}" content="${esc(v)}" />` : '')
  const head = [`<title data-seo>${esc(seo.title)}</title>`, m('description', seo.description), seo.noindex ? m('robots', 'noindex') : `<link data-seo rel="canonical" href="${esc(seo.canonical)}" />`, seo.verification ? `<meta name="google-site-verification" content="${esc(seo.verification)}" />` : '',
    m('og:type', 'website', 'property'), m('og:site_name', seo.siteName, 'property'), m('og:locale', 'en_IN', 'property'), m('og:url', seo.canonical, 'property'), m('og:title', seo.title, 'property'), m('og:description', seo.description, 'property'), m('og:image', seo.image, 'property'), m('twitter:card', seo.image && 'summary_large_image'),
    ...seo.jsonLd.map((x) => `<script data-seo type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`)].filter(Boolean).join('\n    ')
  const plain = `<noscript><h1>${esc(seo.heading)}</h1>${seo.description ? `<p>${esc(seo.description)}</p>` : ''}${seo.links.length ? `<ul>${seo.links.map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join('')}</ul>` : ''}</noscript>`
  // Functions, because a "$" in a name would be special in a replacement string.
  return html.replace(/<title>[^<]*<\/title>/, () => head).replace('<div id="root"></div>', () => `<div id="root"></div>${plain}`)
}
export async function renderPage(path, html, api, get = fetch) {
  if (PRIVATE.test(path)) return { html: html.replace('</title>', '</title>\n    <meta name="robots" content="noindex" />'), status: 200 }
  try {
    const r = await get(`${api}/api/v1/seo?path=${encodeURIComponent(path)}`, { signal: AbortSignal.timeout(2500) })
    if (!r.ok) return { html, status: 200 }
    const seo = await r.json(); return { html: inject(html, seo), status: seo.status }
  } catch { return { html, status: 200 } }
}
/** The visitor's address, vouched for by the shared secret. Anything the visitor sent under these names is replaced. */
function visitor(headers, request, env) {
  for (const k of ['x-edge-key', 'x-client-ip']) headers.delete(k)
  const ip = request.headers.get('cf-connecting-ip'); if (env.EDGE_SECRET && ip) { headers.set('x-edge-key', env.EDGE_SECRET); headers.set('x-client-ip', ip) }
  return headers
}
/** Passes a request to the API, so shop and API share one address and the sign-in cookie works without a domain of its own. */
async function relay(request, env, to) {
  try {
    const headers = visitor(new Headers(request.headers), request, env), body = ['GET', 'HEAD'].includes(request.method) ? undefined : request.body
    return await fetch(to, { method: request.method, headers, body, redirect: 'manual', ...(body && { duplex: 'half' }) })
  } catch { return Response.json({ error: { code: 'offline', message: 'The shop is starting up. Please try again in a minute.' } }, { status: 503 }) }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url), own = (env.VITE_API_URL ?? '').replace(/\/$/, ''), hidden = (env.API_ORIGIN ?? '').replace(/\/$/, ''), api = hidden || own || url.origin
    if (hidden && url.pathname.startsWith('/api/')) return relay(request, env, hidden + url.pathname + url.search)
    if (url.pathname === '/sitemap.xml') return hidden ? relay(request, env, `${hidden}/sitemap.xml`) : fetch(`${api}/sitemap.xml`)
    if (!isPage(url.pathname) || !['GET', 'HEAD'].includes(request.method)) return env.ASSETS.fetch(request)
    const shell = await env.ASSETS.fetch(new URL('/', url)), page = await renderPage(url.pathname, await shell.text(), api, (u, init) => fetch(u, { ...init, headers: visitor(new Headers(), request, env) }))
    return new Response(page.html, { status: page.status, headers: { ...securityHeaders(own), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' } })
  },
}
