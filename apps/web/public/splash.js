/* Chooses the opening before the first paint. Its own file because the site's security policy allows no inline script.
   full: the homepage every time it is loaded or refreshed, and the first page of a visit. quiet: other loads, shown only if they are slow. Without this file there is no opening. */
(function () {
  if (/^\/admin(\/|$)/.test(location.pathname)) return
  var seen = true
  try { seen = !!sessionStorage.getItem('opened'); sessionStorage.setItem('opened', '1') } catch (e) { /* storage is blocked: stay quiet */ }
  document.documentElement.dataset.splash = (seen && location.pathname !== '/') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'quiet' : 'full'
})()
