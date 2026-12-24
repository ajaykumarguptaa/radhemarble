import './lib/zod-setup'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, useRouteError } from 'react-router'
import { Loading } from './components/ui'
import { queryClient } from './lib/api'
import { openSplash, splashReady } from './lib/splash'
import StoreLayout from './store/Layout'
import Home from './store/pages/Home'
import './styles.css'

function Crash() {
  const e = useRouteError(), stale = e instanceof Error && /dynamically imported module|Importing a module/.test(e.message)
  return <div className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="title">{stale ? 'This page did not load' : 'This page hit a problem'}</h1><p className="mt-3 text-muted">{stale ? 'Check your internet connection, then reload.' : 'Reload the page to continue.'}</p><button type="button" onClick={() => location.reload()} className="mt-6 min-h-12 rounded-md bg-ink px-6 font-semibold text-white">Reload</button></div></div>
}
/** Route-level code splitting. */
const page = <M extends Record<string, any>>(load: () => Promise<M>, key: keyof M & string = 'default', props?: object) => ({ lazy: async () => { const C = (await load())[key] as ComponentType<any>; return { Component: () => <C {...props} /> } } })
const info = () => import('./store/pages/Info'), account = () => import('./store/account/Account'), listing = () => import('./store/pages/Listing'), auth = () => import('./store/pages/Auth')

const router = createBrowserRouter([
  { path: '/admin/*', ...page(() => import('./admin/App')), errorElement: <Crash />, hydrateFallbackElement: <Loading /> },
  { element: <StoreLayout />, errorElement: <Crash />, hydrateFallbackElement: <Loading />, children: [
    { index: true, element: <Home /> },
    { path: 'products', ...page(listing, 'default', { mode: 'all' }) }, { path: 'search', ...page(listing, 'default', { mode: 'search' }) }, { path: 'category/:slug', ...page(listing, 'default', { mode: 'category' }) }, { path: 'collection/:slug', ...page(listing, 'default', { mode: 'collection' }) },
    { path: 'product/:slug', ...page(() => import('./store/pages/ProductPage')) }, { path: 'categories', ...page(info, 'Categories') }, { path: 'brands', ...page(info, 'Brands') }, { path: 'wishlist', ...page(info, 'Wishlist') }, { path: 'calculator', ...page(info, 'CalculatorPage') },
    { path: 'cart', ...page(() => import('./store/pages/Cart')) }, { path: 'quotation', ...page(() => import('./store/pages/Quotation')) }, { path: 'login', ...page(auth, 'default', { mode: 'login' }) }, { path: 'recover', ...page(() => import('./store/pages/Recover')) }, { path: 'register', ...page(auth, 'default', { mode: 'register' }) },
    { path: 'about', ...page(info, 'TextPage', { page: 'about' }) }, { path: 'privacy', ...page(info, 'TextPage', { page: 'privacy' }) }, { path: 'terms', ...page(info, 'TextPage', { page: 'terms' }) }, { path: 'faq', ...page(info, 'Faq') }, { path: 'contact', ...page(info, 'Contact') }, { path: 'showroom', ...page(info, 'Showroom') },
    { ...page(account, 'RequireUser'), children: [{ path: 'checkout', ...page(() => import('./store/pages/Checkout')) }, { path: 'account', ...page(account, 'AccountLayout'), children: [{ index: true, ...page(account, 'Profile') }, { path: 'orders', ...page(account, 'Orders') }, { path: 'orders/:id', ...page(account, 'OrderPage') }, { path: 'quotations', ...page(account, 'Quotations') }, { path: 'quotations/:id', ...page(account, 'QuotationPage') }, { path: 'addresses', ...page(account, 'Addresses') }] }] },
    { path: '*', ...page(info, 'NotFound') },
  ] },
])
const routed = new Promise<void>((done) => { if (router.state.initialized) done(); else { const off = router.subscribe((s) => { if (s.initialized) { off(); done() } }) } })
// Not a top-level await: the page chunks import this file, and would wait for it while it waits for them.
void splashReady(routed).then(() => {
  openSplash()
  createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>)
})
