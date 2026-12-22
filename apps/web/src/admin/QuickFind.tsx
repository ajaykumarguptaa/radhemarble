import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { Input, Modal } from '@/components/ui'
import { api, qs } from '@/lib/api'
import { useDebounced } from '@/lib/hooks'
type Hit = { kind: string; label: string; detail: string; to: string }
/** Opens with the header button, Ctrl K or ⌘ K. */
export function QuickFind({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: Hit[] }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), term = useDebounced(q.trim(), 200), nav = useNavigate()
  const { data, isFetching, error } = useQuery({ queryKey: ['admin', 'find', term], queryFn: ({ signal }) => api<Hit[]>(`/admin/search${qs({ q: term })}`, { signal }), enabled: open && term.length > 1, placeholderData: keepPreviousData, staleTime: 5000 })
  useEffect(() => { if (open) { setQ(''); setAt(0) } }, [open]); useEffect(() => setAt(0), [q])
  const here = pages.filter((p) => p.label.toLowerCase().includes(q.trim().toLowerCase())), list = [...(q.trim().length > 1 ? here.slice(0, 5) : here), ...(q.trim().length > 1 ? (data ?? []) : [])], cur = Math.min(at, list.length - 1)
  const go = (h?: Hit) => { if (h) { onClose(); void nav(h.to) } }
  const key = (e: KeyboardEvent) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (by && list.length) { e.preventDefault(); const n = (cur + by + list.length) % list.length; setAt(n); document.getElementById(`find-${n}`)?.scrollIntoView({ block: 'nearest' }) } else if (e.key === 'Enter') { e.preventDefault(); go(list[cur]) } }
  return <Modal open={open} onClose={onClose} title="Find anything"><label className="relative block"><span className="sr-only">Find products, slabs, suppliers and pages</span><Search aria-hidden className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-soft" /><Input type="search" autoFocus role="combobox" aria-expanded aria-controls="find-list" aria-activedescendant={list.length ? `find-${cur}` : undefined} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="Product, SKU, slab, supplier, phone" className="pl-11" /></label>
    <ul id="find-list" role="listbox" aria-label="Results" className="mt-3 min-h-60">{list.map((h, i) => <li key={`${h.kind}${h.to}${h.label}`} id={`find-${i}`} role="option" aria-selected={i === cur} onMouseMove={() => setAt(i)} onClick={() => go(h)} className={`flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2 ${i === cur ? 'bg-sand' : ''}`}><span className="min-w-0"><span className="block truncate font-medium">{h.label}</span>{h.detail && <span className="block truncate text-sm text-muted">{h.detail}</span>}</span><span className="shrink-0 text-sm text-muted">{h.kind}</span></li>)}</ul>
    <p role="status" className="text-sm text-muted">{error ? 'Search is not available right now.' : !list.length && !isFetching && term === q.trim() ? `Nothing matches "${q.trim()}".` : ''}</p></Modal>
}
