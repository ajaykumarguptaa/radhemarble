import { useState } from 'react'
import { Upload } from 'lucide-react'
import { formatINR } from '@showroom/shared'
import { Button, Field, Input, Modal, Select } from '@/components/ui'
import { api } from '@/lib/api'
import { downloadCsv, parseCsv, type CsvRow } from '@/lib/csv'
import { toast } from '@/lib/hooks'
import { post, useOptions, useSave } from './kit'
import type { Row } from './Crud'
const ACTIONS = { status: 'Status', category: 'Category', price: 'Prices by a percentage', discount: 'Discount', featured: 'Featured', new: 'New arrival' } as const
const FIRST: Record<keyof typeof ACTIONS, string> = { status: 'active', category: '', price: '', discount: '', featured: 'yes', new: 'yes' }
/** Changes every selected product in one step. */
export function BulkBar({ ids, onClear }: { ids: string[]; onClear: () => void }) {
  const [open, setOpen] = useState(false), [action, setAction] = useState<keyof typeof ACTIONS>('status'), [v, setV] = useState('active'), cats = useOptions<Row>('/categories', open), n = `${ids.length} ${ids.length === 1 ? 'product' : 'products'}`
  const save = useSave(() => post<{ changed: number }>('/products/bulk', { ids, action, value: action === 'price' || action === 'discount' ? Number(v) : action === 'featured' || action === 'new' ? v === 'yes' : v }), `${n} updated`, () => { setOpen(false); onClear() })
  if (!ids.length) return null
  const pct = Number(v), yes = <Select value={v} onChange={(e) => setV(e.target.value)}><option value="yes">Yes</option><option value="no">No</option></Select>
  return <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-paper px-4 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] md:-mx-8 md:px-8"><p role="status" className="mr-auto font-medium">{n} selected</p><Button variant="ghost" onClick={onClear}>Clear</Button><Button onClick={() => setOpen(true)}>Change selected</Button>
    <Modal open={open} onClose={() => setOpen(false)} title={`Change ${n}`} footer={<Button type="submit" form="bulk" busy={save.isPending}>Change {n}</Button>}><form id="bulk" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <Field label="What to change"><Select value={action} onChange={(e) => { const a = e.target.value as keyof typeof ACTIONS; setAction(a); setV(FIRST[a]) }}>{Object.entries(ACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      {action === 'status' && <Field label="New status"><Select value={v} onChange={(e) => setV(e.target.value)}><option value="active">Active, on the website</option><option value="draft">Draft, hidden</option><option value="archived">Archived</option></Select></Field>}
      {action === 'category' && <Field label="New category"><Select required value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.parentId ? `${cats.find((y) => y.id === c.parentId)?.name} / ` : ''}{c.name}</option>)}</Select></Field>}
      {action === 'price' && <Field label="Percentage" hint={pct ? `${formatINR(1000)} becomes ${formatINR(1000 * (1 + pct / 100))}. Slabs in stock change too.` : 'Use a minus sign to lower prices, such as -5'}><Input type="number" step="0.01" min={-90} max={500} required value={v} onChange={(e) => setV(e.target.value)} /></Field>}
      {action === 'discount' && <Field label="Discount %" hint="0 removes the discount"><Input type="number" step="0.01" min={0} max={100} required value={v} onChange={(e) => setV(e.target.value)} /></Field>}
      {action === 'featured' && <Field label="Show as featured">{yes}</Field>}{action === 'new' && <Field label="Show as new arrival">{yes}</Field>}</form></Modal></div>
}
type Result = { applied: boolean; changes: { sku: string; name: string; field: string; from: string; to: string }[]; errors: { row: number; sku: string; message: string }[] }
/** Download the catalogue, edit prices in a spreadsheet, check the changes, then apply them. */
export function Spreadsheet({ open, onClose, canEdit }: { open: boolean; onClose: () => void; canEdit: boolean }) {
  const [rows, setRows] = useState<object[]>([]), [r, setR] = useState<Result | null>(null), close = () => { setR(null); setRows([]); onClose() }
  const get = useSave(async () => { const x = await api<CsvRow[]>('/admin/products/export'); if (!x.length) throw new Error('There are no products to download'); downloadCsv(`products-${new Date().toLocaleDateString('en-CA')}.csv`, x) }, 'Spreadsheet downloaded')
  const check = useSave((x: object[]) => post<Result>('/products/import', { rows: x }), 'File checked', setR), apply = useSave(() => post<Result>('/products/import', { rows, apply: true }), 'Products updated', close)
  const read = async (f?: File) => {
    if (!f) return
    const data = parseCsv(await f.text()), pick = (x: Record<string, string>, k: string) => x[Object.keys(x).find((y) => y.toLowerCase() === k) ?? ''] ?? ''
    if (!data.length || !Object.keys(data[0]!).some((k) => k.toLowerCase() === 'sku')) { toast.bad('This file needs a column named SKU. Start from the downloaded spreadsheet and save it as CSV.'); return }
    const x = data.map((d) => ({ sku: pick(d, 'sku'), price: pick(d, 'price'), discount: pick(d, 'discount %'), minStock: pick(d, 'reorder at') })); setRows(x); check.mutate(x)
  }
  return <Modal open={open} onClose={close} title="Prices in a spreadsheet" side="wide" footer={r ? <><Button variant="quiet" onClick={() => setR(null)}>Choose another file</Button><Button disabled={!r.changes.length} busy={apply.isPending} onClick={() => apply.mutate()}>{r.changes.length ? `Apply ${r.changes.length} ${r.changes.length === 1 ? 'change' : 'changes'}` : 'Nothing to change'}</Button></> : undefined}>
    {!r ? <ol className="grid gap-6"><li><h3 className="text-base">1. Download your products</h3><p className="mt-1 mb-3 text-muted">Opens in Excel, Numbers or Google Sheets.</p><Button variant="secondary" busy={get.isPending} onClick={() => get.mutate()}>Download spreadsheet</Button></li>{canEdit && <><li><h3 className="text-base">2. Edit Price, Discount % or Reorder at</h3><p className="mt-1 text-muted">Leave the SKU as it is. Empty cells and other columns are ignored. Save the file as CSV.</p></li><li><h3 className="text-base">3. Upload it</h3><p className="mt-1 mb-3 text-muted">You will see every change before anything is saved.</p><label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-md bg-ink px-5 font-semibold text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-clay-deep"><Upload className="size-4" />{check.isPending ? 'Checking' : 'Choose CSV file'}<input type="file" accept=".csv,text/csv" disabled={check.isPending} className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} /></label></li></>}</ol>
      : <div className="grid gap-5">{r.errors.length > 0 && <section role="alert" className="rounded-r-md border-l-2 border-bad bg-card p-4"><h3 className="text-base">{r.errors.length} {r.errors.length === 1 ? 'problem' : 'problems'}, left unchanged</h3><ul className="mt-2 max-h-40 overflow-y-auto text-[.9375rem]">{r.errors.map((e, i) => <li key={i}>Row {e.row}{e.sku && `, ${e.sku}`}: {e.message}</li>)}</ul></section>}
        {r.changes.length ? <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-card">{r.changes.map((c, i) => <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2.5"><span className="min-w-0"><span className="block font-medium">{c.name}</span><span className="text-sm break-all text-muted">{c.sku}</span></span><span className="tnum">{c.field}: <s className="text-muted">{c.from || 'none'}</s> <strong>{c.to}</strong></span></li>)}</ul> : <p className="text-muted">Everything in this file already matches your products.</p>}</div>}</Modal>
}
