import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { PriceUnit, StockUnit } from '@showroom/shared'
import { Img } from '@/components/Img'
import { Badge, btn, Button, Empty, ErrorBox, Input, Loading, Modal, Pager, Select } from '@/components/ui'
import { api, qs, upload } from '@/lib/api'
import { toast, useDebounced } from '@/lib/hooks'
import type { Page } from '@/lib/types'

export const Head = ({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: [string, string] }) => <div className="mb-5 md:mb-7">{back && <Link to={back[0]} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">← {back[1]}</Link>}<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3"><h1 className="text-[1.75rem] md:text-3xl">{title}</h1>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div></div>
export const Panel = ({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => <section className={`min-w-0 rounded-md border border-line bg-card p-4 sm:p-6 ${className}`}>{(title || action) && <div className="mb-4 flex items-center justify-between gap-3">{title && <h2 className="text-lg">{title}</h2>}{action}</div>}{children}</section>
export type Col<T> = { head: string; cell: (r: T) => ReactNode; num?: boolean; /** Becomes the card heading on phones. */ main?: boolean }
export type Selection = { ids: Set<string>; set: (ids: Set<string>) => void; name: (r: any) => string }
/** A table from tablet up, a list of cards on phones. */
export function DataView<T extends object>({ rows, cols, rowKey, to, onOpen, actions, select }: { select?: Selection; rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; to?: (r: T) => string; onOpen?: (r: T) => void; actions?: (r: T) => ReactNode }) {
  const wrap = (r: T, c: ReactNode) => (to ? <Link to={to(r)} className="font-semibold underline-offset-4 hover:underline">{c}</Link> : onOpen ? <button type="button" onClick={() => onOpen(r)} className="text-left font-semibold underline-offset-4 hover:underline">{c}</button> : c)
  const box = 'size-5 shrink-0', flip = (k: string) => { const n = new Set(select!.ids); n.delete(k) || n.add(k); select!.set(n) }, every = !!select && rows.every((r) => select.ids.has(rowKey(r))), all = () => { const n = new Set(select!.ids); rows.forEach((r) => (every ? n.delete(rowKey(r)) : n.add(rowKey(r)))); select!.set(n) }
  return <>{select && <label className="mb-3 flex min-h-11 cursor-pointer items-center gap-3 px-4 xl:hidden"><input type="checkbox" className={box} checked={every} onChange={all} />Select all on this page</label>}<div className="relative hidden overflow-x-auto rounded-md border border-line bg-card xl:block"><table className="w-full text-[.9375rem]"><thead><tr className="border-b border-line text-left text-sm text-muted">{select && <th className="w-px py-3 pl-4"><input type="checkbox" aria-label="Select all on this page" className={`${box} block`} checked={every} onChange={all} /></th>}{cols.map((c) => <th key={c.head} scope="col" className={`px-4 py-3 font-medium ${c.num ? 'text-right' : ''}`}>{c.head}</th>)}{actions && <th className="px-4"><span className="sr-only">Actions</span></th>}</tr></thead><tbody className="divide-y divide-line">{rows.map((r) => <tr key={rowKey(r)} className={select?.ids.has(rowKey(r)) ? 'bg-sand' : 'hover:bg-paper'}>{select && <td className="py-3 pl-4"><input type="checkbox" aria-label={`Select ${select.name(r)}`} className={`${box} block`} checked={select.ids.has(rowKey(r))} onChange={() => flip(rowKey(r))} /></td>}{cols.map((c) => <td key={c.head} className={`px-4 py-3 align-middle ${c.num ? 'tnum text-right whitespace-nowrap' : ''}`}>{c.main ? wrap(r, c.cell(r)) : c.cell(r)}</td>)}{actions && <td className="px-4 py-2"><div className="flex justify-end gap-1">{actions(r)}</div></td>}</tr>)}</tbody></table></div>
    <ul className="grid gap-3 md:grid-cols-2 xl:hidden">{rows.map((r) => <li key={rowKey(r)} className={`rounded-md border p-4 ${select?.ids.has(rowKey(r)) ? 'border-ink bg-sand' : 'border-line bg-card'}`}>{select && <label className="-mt-2 -ml-2 flex min-h-11 w-fit cursor-pointer items-center gap-3 px-2 text-sm text-muted"><input type="checkbox" aria-label={`Select ${select.name(r)}`} className={box} checked={select.ids.has(rowKey(r))} onChange={() => flip(rowKey(r))} />Select</label>}{cols.filter((c) => c.main).map((c) => <div key={c.head} className="mb-2 [&>a]:flex [&>a]:min-h-11 [&>a]:items-center [&>button]:flex [&>button]:min-h-11 [&>button]:w-full [&>button]:items-center">{wrap(r, c.cell(r))}</div>)}<dl className="grid gap-1.5 text-[.9375rem]">{cols.filter((c) => !c.main).map((c) => <div key={c.head} className="flex items-baseline justify-between gap-4"><dt className="shrink-0 text-muted">{c.head}</dt><dd className="tnum min-w-0 text-right break-words">{c.cell(r)}</dd></div>)}</dl>{actions?.(r) && <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">{actions(r)}</div>}</li>)}</ul></>
}
export type FilterDef = { key: string; label: string; /** Text while nothing is chosen. */ any?: string; options: [string, string][] }
export function useList<T, X = object>(path: string, extra: object = {}) {
  const [sp] = useSearchParams(), params = { page: 1, pageSize: 20, ...Object.fromEntries(sp), ...extra }
  return useQuery({ queryKey: ['admin', path, params], queryFn: ({ signal }) => api<Page<T> & X>(`/admin${path}${qs(params)}`, { signal }), placeholderData: keepPreviousData })
}
export function Toolbar({ search = 'Search', filters = [], dates }: { search?: string | false; filters?: FilterDef[]; dates?: boolean }) {
  const [sp, set] = useSearchParams(), [q, setQ] = useState(sp.get('q') ?? ''), d = useDebounced(q)
  // Built on the last change, not the last render: a filter picked while the search is being applied must not undo it.
  const now = useRef(sp); useEffect(() => { now.current = sp }, [sp])
  const put = (k: string, v: string) => { if ((now.current.get(k) ?? '') === v) return; const p = new URLSearchParams(now.current); v ? p.set(k, v) : p.delete(k); p.delete('page'); now.current = p; set(p, { replace: true }) }
  const first = useRef(true); useEffect(() => { if (first.current) first.current = false; else put('q', d.trim()) }, [d])
  return <div className="mb-4 grid gap-2 sm:flex sm:flex-wrap">{search !== false && <label className="relative sm:w-80"><span className="sr-only">{search}</span><Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-soft" /><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={search} className="pl-9" /></label>}{filters.map((f) => <Select key={f.key} aria-label={f.label} value={sp.get(f.key) ?? ''} onChange={(e) => put(f.key, e.target.value)} className="sm:!w-auto"><option value="">{f.any ?? `${f.label}: all`}</option>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>)}{dates && <div className="grid grid-cols-2 gap-2 sm:flex">{([['from', 'From'], ['to', 'To']] as const).map(([k, l]) => <label key={k} className="flex min-w-0 items-center gap-2 text-sm text-muted max-sm:flex-col max-sm:items-stretch max-sm:gap-1">{l}<Input type="date" value={sp.get(k) ?? ''} onChange={(e) => put(k, e.target.value)} className="min-w-0 sm:!w-auto" /></label>)}</div>}</div>
}
export const Figures = ({ items }: { items: [string, ReactNode][] }) => <dl className="mb-5 grid grid-cols-2 overflow-hidden rounded-md border border-line bg-card sm:grid-cols-4">{items.map(([k, v], i) => <div key={k} className={`-mr-px -mb-px border-r border-b border-line p-4 ${items.length % 2 && !i ? 'max-sm:col-span-2' : ''} ${items.length === 3 && !i ? 'sm:col-span-2' : ''}`}><dt className="text-sm text-muted">{k}</dt><dd className="tnum mt-1 truncate text-xl font-semibold tracking-tight">{v}</dd></div>)}</dl>
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export function ListBody<T extends object>({ q, empty, ...p }: { q: { data?: Page<T>; error: unknown; refetch: () => unknown }; empty: string; cols: Col<T>[]; rowKey: (r: T) => string; to?: (r: T) => string; onOpen?: (r: T) => void; actions?: (r: T) => ReactNode; select?: Selection }) {
  const [, set] = useSearchParams()
  if (q.error) return <ErrorBox error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />; if (!q.data.items.length) return <Empty title={empty} />
  return <><DataView rows={q.data.items} {...p} /><Pager page={q.data.page} pageCount={q.data.pageCount} onPage={(n) => set((s) => { s.set('page', String(n)); return s })} /></>
}
/** Mutation that refreshes admin data, reports the outcome and optionally continues. */
export function useSave<V = void, R = unknown>(fn: (v: V) => Promise<R>, ok: string, then?: (r: R, v: V) => void) {
  const qc = useQueryClient(), busy = useRef(false)
  // Answers still on their way were read before this change. A first load would otherwise be kept, and show old rows.
  const m = useMutation({ mutationFn: fn, onSuccess: (r, v) => { void qc.cancelQueries().then(() => qc.invalidateQueries()); toast.ok(ok); then?.(r, v) }, onError: toast.bad, onSettled: () => { busy.current = false } })
  // The button is disabled only after the next render, so a fast double tap would otherwise save twice.
  return { ...m, mutate: (v: V) => { if (busy.current) return; busy.current = true; m.mutate(v) } }
}
export const post = <R = unknown,>(path: string, body: unknown = {}, method = 'POST') => api<R>(`/admin${path}`, { method, body })

export type Asset = { id: string; secureUrl: string; altText: string; publicId: string; folder: string; format: string | null; width: number | null; height: number | null; bytes: number | null; provider: string }
export type MediaPage = { folders: string[]; configured: boolean }
export function Uploader({ folder, onDone, configured }: { folder: string; onDone: (a: Asset) => void; configured?: boolean }) {
  const [jobs, setJobs] = useState<{ name: string; p: number; error?: string }[]>([]), [over, setOver] = useState(false), qc = useQueryClient()
  const run = async (files: FileList | null) => {
    const list = [...(files ?? [])]; setJobs(list.map((f) => ({ name: f.name, p: 0 }))); let failed = 0
    for (const [n, f] of list.entries()) {
      const set = (x: object) => setJobs((j) => j.map((y, m) => (m === n ? { ...y, ...x } : y)))
      if (f.size > 10 * 1024 * 1024) { set({ error: 'Larger than 10 MB' }); failed++; continue }
      const d = new FormData(); d.append('folder', folder); d.append('altText', f.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')); d.append('file', f)
      try { onDone(await upload<Asset>('/admin/media', d, (p) => set({ p }))); set({ p: 1 }) } catch (e) { set({ error: (e as Error).message }); failed++ }
    }
    void qc.invalidateQueries({ queryKey: ['admin', '/media'] }); if (!failed) setTimeout(() => setJobs([]), 1200)
  }
  return <div>{configured === false && <p className="mb-3 rounded-r-md border-l-2 border-warn bg-card p-3 text-[.9375rem]">Cloudinary is not connected, so uploads will fail. Add the three CLOUDINARY keys to the API environment and restart it.</p>}
    <label onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void run(e.dataTransfer.files) }} className={`flex min-h-24 cursor-pointer items-center justify-center gap-3 rounded-md border border-dashed p-4 text-center has-focus-visible:outline-2 has-focus-visible:outline-clay-deep ${over ? 'border-ink bg-sand' : 'border-line-strong bg-card hover:border-ink'}`}><ImagePlus className="size-6 shrink-0 text-soft" /><span><span className="font-semibold">Upload photos</span><span className="block text-sm text-muted">Choose or drop images, up to 10 MB each</span></span><input type="file" multiple accept="image/*" className="sr-only" onChange={(e) => { void run(e.target.files); e.target.value = '' }} /></label>
    {jobs.length > 0 && <ul aria-live="polite" className="mt-3 grid gap-2 text-sm">{jobs.map((j, i) => <li key={i}><div className="flex justify-between gap-3"><span className="truncate">{j.name}</span><span className={`shrink-0 ${j.error ? 'text-bad-deep' : 'tnum'}`}>{j.error ?? `${Math.round(j.p * 100)}%`}</span></div>{!j.error && <div className="mt-1 h-1 bg-sand"><div className="h-full bg-ink transition-[width]" style={{ width: `${j.p * 100}%` }} /></div>}</li>)}</ul>}</div>
}
/** One tap to the camera or the gallery. For browsing earlier photos there is MediaPicker. */
export function UploadButton({ folder, onDone, multiple, label = 'Upload photo' }: { folder: string; onDone: (a: Picked) => void; multiple?: boolean; label?: string }) {
  const [p, setP] = useState<number | null>(null), qc = useQueryClient()
  const run = async (files: File[]) => {
    for (const [i, f] of files.entries()) {
      if (f.size > 10 * 1024 * 1024) { toast.bad(new Error(`${f.name} is larger than 10 MB`)); continue }
      const d = new FormData(); d.append('folder', folder); d.append('altText', f.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')); d.append('file', f); setP(i / files.length)
      try { const a = await upload<Asset>('/admin/media', d, (x) => setP((i + x) / files.length)); onDone({ id: a.id, url: a.secureUrl }) } catch (e) { toast.bad(e) }
    }
    setP(null); void qc.invalidateQueries({ queryKey: ['admin', '/media'] })
  }
  return <label className={`${btn({ variant: 'secondary', size: 'sm' })} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-clay-deep`}><ImagePlus aria-hidden className="size-4" /><span aria-live="polite">{p === null ? label : `Uploading ${Math.round(p * 100)}%`}</span><input type="file" accept="image/*" multiple={multiple} disabled={p !== null} className="sr-only" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; void run(l) }} /></label>
}
export type Picked = { id: string; url: string }
export function MediaPicker({ open, onClose, onPick, folder = 'products/tiles', multiple }: { open: boolean; onClose: () => void; onPick: (a: Picked[]) => void; folder?: string; multiple?: boolean }) {
  const [q, setQ] = useState(''), term = useDebounced(q), [page, setPage] = useState(1), [to, setTo] = useState(folder), [sel, setSel] = useState<Picked[]>([])
  useEffect(() => { if (open) { setSel([]); setTo(folder); setPage(1) } }, [open])
  const { data } = useQuery({ queryKey: ['admin', '/media', 'pick', term, page], queryFn: () => api<Page<Asset> & MediaPage>(`/admin/media${qs({ q: term, page, pageSize: 24 })}`), enabled: open, placeholderData: keepPreviousData })
  const toggle = (a: Asset) => { const x = { id: a.id, url: a.secureUrl }; if (!multiple) { onPick([x]); onClose() } else setSel((s) => (s.some((y) => y.id === a.id) ? s.filter((y) => y.id !== a.id) : [...s, x])) }
  return <Modal open={open} onClose={onClose} title="Choose photos" side="wide" footer={multiple && <Button disabled={!sel.length} onClick={() => { onPick(sel); onClose() }}>Use {sel.length || ''} {sel.length === 1 ? 'photo' : 'photos'}</Button>}><div className="grid gap-4"><div className="grid gap-2 sm:grid-cols-2"><Input type="search" aria-label="Search photos" placeholder="Search photos" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} /><Select aria-label="Upload to folder" value={to} onChange={(e) => setTo(e.target.value)}>{(data?.folders ?? [folder]).map((f) => <option key={f} value={f}>Upload to {f}</option>)}</Select></div><Uploader folder={to} configured={data?.configured} onDone={(a) => multiple && setSel((s) => [...s, { id: a.id, url: a.secureUrl }])} />{!data ? <Loading /> : <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">{data.items.map((a) => { const on = sel.some((s) => s.id === a.id); return <button key={a.id} type="button" aria-pressed={on} aria-label={a.altText || a.publicId} onClick={() => toggle(a)} className={`overflow-hidden rounded-lg ${on ? 'outline-3 outline-offset-1 outline-clay' : 'hover:opacity-80'}`}><Img image={a.secureUrl} alt="" ratio={1} sizes="160px" className="w-full" /></button> })}</div>}{data && <Pager page={data.page} pageCount={data.pageCount} onPage={setPage} />}</div></Modal>
}
export function ImageField({ label, value, url, onChange, folder }: { label: string; value: string | null; url?: string | null; onChange: (id: string | null, url: string | null) => void; folder: string }) {
  const [open, setOpen] = useState(false)
  return <div><p className="mb-1.5 text-sm font-medium">{label}</p><div className="flex flex-wrap items-center gap-3">{value ? <Img image={url} alt="" ratio={1.4} sizes="112px" className="w-28 rounded-sm" /> : <div className="grid aspect-[1.4] w-28 place-items-center rounded-md border border-dashed border-line-strong text-soft"><ImagePlus className="size-5" /></div>}<UploadButton folder={folder} onDone={(a) => onChange(a.id, a.url)} /><Button variant="quiet" size="sm" onClick={() => setOpen(true)}>{value ? 'Change' : 'Choose'}</Button>{value && <Button variant="ghost" size="sm" onClick={() => onChange(null, null)}>Remove</Button>}</div><MediaPicker open={open} onClose={() => setOpen(false)} folder={folder} onPick={([a]) => a && onChange(a.id, a.url)} /></div>
}
export type StockRow = { variantId: string; productId: string; productName: string; variantName: string; sku: string; image: string | null; stockUnit: StockUnit; tracksSlabs: boolean; minStock: number; coverageSqft: number | null; onHand: number; reserved: number; damaged: number; available: number; value: string; price: string | null; priceUnit: PriceUnit; discountPercent: number; taxRate: number; category: string; places: { id: string; name: string; available: number; rack: string | null }[] }
export function VariantPicker({ value, onPick, label = 'Product', filter }: { value?: StockRow | null; onPick: (v: StockRow | null) => void; label?: string; filter?: (r: StockRow) => boolean }) {
  const [q, setQ] = useState(''), term = useDebounced(q.trim(), 200), { data } = useQuery({ queryKey: ['admin', '/inventory', 'pick', term], queryFn: () => api<Page<StockRow>>(`/admin/inventory${qs({ q: term, pageSize: 20 })}`), enabled: !value })
  if (value) return <div><p className="mb-1.5 text-sm font-medium">{label}</p><div className="flex min-h-12 items-center gap-3 rounded-md border border-line-strong bg-card py-1 pl-3.5"><div className="min-w-0 flex-1"><p className="truncate font-medium">{value.productName}</p><p className="truncate text-sm text-muted">{value.variantName}, {value.sku}</p></div><button type="button" aria-label="Change product" onClick={() => onPick(null)} className="grid size-11 place-items-center"><X className="size-4" /></button></div></div>
  const list = data?.items.filter(filter ?? (() => true)) ?? []
  return <div><label className="block"><span className="mb-1.5 block text-sm font-medium">{label}</span><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or SKU" /></label><ul className="mt-1 max-h-60 overflow-y-auto rounded-md border border-line bg-card">{list.map((r) => <li key={r.variantId}><button type="button" onClick={() => onPick(r)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3.5 py-2 text-left hover:bg-sand"><span className="min-w-0"><span className="block truncate">{r.productName}</span><span className="block truncate text-sm text-muted">{r.variantName}, {r.sku}</span></span><Badge tone={r.available > 0 ? 'plain' : 'bad'}>{r.available}</Badge></button></li>)}{data && !list.length && <li className="p-4 text-muted">No match</li>}</ul></div>
}
export const DeleteButton = ({ onClick, label }: { onClick: () => void; label: string }) => <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-11 place-items-center rounded-md text-muted hover:bg-sand hover:text-bad-deep"><Trash2 className="size-4.5" /></button>
export type Named = { id: string; name: string }
export const useOptions = <T extends object = Named>(path: string, enabled = true) => useQuery({ queryKey: ['admin', path, 'options'], queryFn: () => api<Page<T>>(`/admin${path}?pageSize=100`).then((r) => r.items), enabled }).data ?? []

/** The last look before something new is saved or goes on the website. */
export function ListingCheck({ title, action, photo, rows, warn, onClose, onConfirm }: { title: string; action: string; photo?: string; rows: [string, ReactNode][]; warn: string[]; onClose: () => void; onConfirm: () => void }) {
  return <Modal open onClose={onClose} title={title} footer={<><Button variant="quiet" onClick={onClose}>Go back</Button><Button onClick={() => { onClose(); onConfirm() }}>{action}</Button></>}><div className="grid gap-4">{photo && <Img image={photo} alt="" ratio={1.6} sizes="480px" className="w-full rounded-lg" />}<dl className="divide-y divide-line">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 text-right font-medium break-words">{v}</dd></div>)}</dl>{warn.map((w) => <p key={w} className="rounded-r-md border-l-2 border-warn bg-card p-3">{w}</p>)}</div></Modal>
}
