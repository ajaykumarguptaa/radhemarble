import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Permission } from '@showroom/shared'
import { api, errorText, settingsRefresh } from './api'
import type { Brand, Card, Cart, Category, Collection, PublicSettings, User } from './types'

type Toast = { id: number; text: string; tone: 'ok' | 'bad'; action?: { label: string; to: string } }
export const useToasts = create<{ list: Toast[]; push: (t: Omit<Toast, 'id'>) => void; drop: (id: number) => void }>((set) => ({
  list: [], drop: (id) => set((s) => ({ list: s.list.filter((t) => t.id !== id) })),
  push: (t) => { const id = Date.now() + Math.random(); set((s) => ({ list: [...s.list.slice(-1), { ...t, id }] })); setTimeout(() => set((s) => ({ list: s.list.filter((x) => x.id !== id) })), t.tone === 'bad' ? 7000 : 4500) },
}))
export const toast = { ok: (text: string, action?: Toast['action']) => useToasts.getState().push({ text, tone: 'ok', action }), bad: (e: unknown) => useToasts.getState().push({ text: typeof e === 'string' ? e : errorText(e), tone: 'bad' }) }

// Refresh real public showroom settings while a visitor is using the site.
// React Query shares requests for this key; hidden tabs do not poll.
export const useSettingsQuery = () => useQuery({ queryKey: ['settings'], queryFn: ({ signal }) => api<PublicSettings>('/settings', { signal }), ...settingsRefresh })
export const useSettings = () => useSettingsQuery().data
/** True until settings say otherwise, so ordering controls never flash up on a view-only site. */
export const useViewOnly = () => useSettings()?.shop.viewOnly ?? true
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories'), staleTime: 300_000 })
export const useBrands = () => useQuery({ queryKey: ['brands'], queryFn: () => api<Brand[]>('/brands'), staleTime: 300_000 })
export const useCollections = () => useQuery({ queryKey: ['collections'], queryFn: () => api<Collection[]>('/collections'), staleTime: 300_000 })
export const useMe = () => { const q = useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User | null }>('/auth/me').then((r) => r.user), staleTime: 60_000 }); return { user: q.data ?? null, loading: q.isPending, error: q.error } }
export const useCan = () => { const { user } = useMe(); return (...p: Permission[]) => p.some((x) => user?.permissions.includes(x)) }
export const useCart = () => useQuery({ queryKey: ['cart'], queryFn: () => api<Cart>('/cart'), enabled: !useViewOnly() })
export function useCartActions() {
  const qc = useQueryClient(), done = (c: Cart) => qc.setQueryData(['cart'], c), onError = (e: unknown) => { toast.bad(e); void qc.invalidateQueries({ queryKey: ['cart'] }) }
  return {
    add: useMutation({ mutationFn: (i: { variantId: string; slabId?: string; quantity: number }) => api<Cart>('/cart/items', { method: 'POST', body: i }), onSuccess: (c) => { done(c); toast.ok('Added to cart', { label: 'View cart', to: '/cart' }) }, onError }),
    set: useMutation({ mutationFn: (i: { id: string; quantity: number }) => api<Cart>(`/cart/items/${i.id}`, { method: 'PATCH', body: { quantity: i.quantity } }), onSuccess: done, onError }),
    remove: useMutation({ mutationFn: (id: string) => api<Cart>(`/cart/items/${id}`, { method: 'DELETE' }), onSuccess: done, onError }),
  }
}
export function useWishlist() {
  const { user } = useMe(), qc = useQueryClient()
  const q = useQuery({ queryKey: ['wishlist'], queryFn: () => api<Card[]>('/wishlist'), enabled: !!user })
  const toggle = useMutation({ mutationFn: ({ id, on }: { id: string; on: boolean }) => api(`/wishlist/${id}`, { method: on ? 'PUT' : 'DELETE' }), onSuccess: (_d, v) => { void qc.invalidateQueries({ queryKey: ['wishlist'] }); toast.ok(v.on ? 'Saved to wishlist' : 'Removed from wishlist', v.on ? { label: 'View', to: '/wishlist' } : undefined) }, onError: toast.bad })
  return { ...q, has: (id: string) => !!q.data?.some((p) => p.id === id), toggle }
}
export type QuoteDraftItem = { variantId: string; slabId?: string; name: string; detail: string; image: string | null; unit: string; quantity: number }
export const useQuoteList = create<{ items: QuoteDraftItem[]; add: (i: QuoteDraftItem) => void; setQty: (key: string, q: number) => void; remove: (key: string) => void; clear: () => void }>()(persist((set) => ({
  items: [], clear: () => set({ items: [] }),
  add: (i) => { set((s) => { const k = quoteKey(i), old = s.items.find((x) => quoteKey(x) === k); return { items: old ? s.items.map((x) => (x === old ? { ...x, quantity: i.slabId ? 1 : x.quantity + i.quantity } : x)) : [...s.items, i] } }); toast.ok('Added to your quotation list', { label: 'Open list', to: '/quotation' }) },
  setQty: (key, quantity) => set((s) => ({ items: s.items.map((x) => (quoteKey(x) === key ? { ...x, quantity } : x)) })), remove: (key) => set((s) => ({ items: s.items.filter((x) => quoteKey(x) !== key) })),
}), { name: 'quote-list' }))
export const quoteKey = (i: { variantId: string; slabId?: string }) => i.variantId + (i.slabId ?? '')
export function useDebounced<T>(value: T, ms = 300) { const [v, set] = useState(value); useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t) }, [value, ms]); return v }
export const formatDate = (d: string | null, time = false) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(time && { hour: 'numeric', minute: '2-digit' }) }) : '')
/** Adds one to an anonymous daily total, at most once per visit. A failure never bothers the visitor. */
export function useTrack(kind: 'product' | 'search', value?: string) {
  useEffect(() => {
    if (!value) return
    const key = `seen:${kind}:${value.toLowerCase()}`
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1') } catch { return }
    void api('/track', { method: 'POST', body: { [kind]: value } }).catch(() => {})
  }, [kind, value])
}
