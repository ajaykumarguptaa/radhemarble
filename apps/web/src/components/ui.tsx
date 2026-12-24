import { ChevronLeft, ChevronRight, LoaderCircle, Minus, Plus, X } from 'lucide-react'
import { cloneElement, useEffect, useId, useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { Link } from 'react-router'
import { humanize } from '@showroom/shared'
import { errorText } from '@/lib/api'
import { useToasts } from '@/lib/hooks'

/** The `in-[.admin]` classes are the admin's plain hover. In the shop, `btn-fill` in styles.css does it. */
const VARIANT = { primary: 'btn-fill bg-ink text-white [--btn-fill:var(--color-clay-deep)] in-[.admin]:hover:bg-[#3a3936] in-[.admin]:active:bg-black', secondary: 'btn-fill btn-swap border border-ink bg-transparent text-ink [--btn-fill:var(--color-ink)] in-[.admin]:hover:bg-ink in-[.admin]:hover:text-white', quiet: 'border border-line-strong bg-card text-ink hover:border-ink', ghost: 'text-ink hover:bg-sand', danger: 'bg-bad-deep text-white hover:bg-[#862a22]', light: 'btn-fill bg-paper text-ink [--btn-fill:#fff] in-[.admin]:hover:bg-white' }
const SIZE = { md: 'min-h-12 px-5 text-[.9375rem] md:min-h-11', lg: 'min-h-13 px-7 text-base', sm: 'min-h-11 px-3.5 text-sm md:min-h-9' }
type BtnStyle = { variant?: keyof typeof VARIANT; size?: keyof typeof SIZE; block?: boolean }
export const btn = ({ variant = 'primary', size = 'md', block }: BtnStyle = {}) => `btn inline-flex items-center justify-center gap-2 rounded-md font-semibold text-center in-[.admin]:transition-colors in-[.admin]:duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${VARIANT[variant]} ${SIZE[size]} ${block ? 'w-full' : ''}`
export function Button({ variant, size, block, busy, className = '', children, disabled, type = 'button', ...p }: ComponentProps<'button'> & BtnStyle & { busy?: boolean }) {
  return <button type={type} {...p} disabled={disabled || busy} aria-busy={busy || undefined} className={`${btn({ variant, size, block })} ${className}`}>{busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}{children}</button>
}
/** Editors can enter outside addresses, phone and email links as well as pages of this site. */
export const SmartLink = ({ to, ...p }: ComponentProps<typeof Link>) => (typeof to === 'string' && /^(https:|tel:|mailto:)/.test(to) ? <a href={to} rel="noreferrer" className={p.className} onClick={p.onClick}>{p.children}</a> : <Link to={to} {...p} />)
export const LinkButton = ({ variant, size, block, className = '', ...p }: ComponentProps<typeof Link> & BtnStyle) => <SmartLink {...p} className={`${btn({ variant, size, block })} ${className}`} />
export const IconButton = ({ label, className = '', ...p }: ComponentProps<'button'> & { label: string }) => <button type="button" aria-label={label} title={label} {...p} className={`inline-grid size-11 shrink-0 place-items-center rounded-md transition-colors hover:bg-sand disabled:opacity-40 ${className}`} />

export function Field({ label, error, hint, children, className = '', optional }: { label: string; error?: string; hint?: ReactNode; children: ReactElement<any>; className?: string; optional?: boolean }) {
  const id = useId(), note = error || hint
  return <div className={`min-w-0 ${className}`}><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}{optional && <span className="font-normal text-muted"> (optional)</span>}</label>{cloneElement(children, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? `${id}-n` : undefined })}{note && <p id={`${id}-n`} className={`mt-1.5 text-sm ${error ? 'text-bad-deep' : 'text-muted'}`}>{note}</p>}</div>
}
export const Input = ({ className = '', ...p }: ComponentProps<'input'>) => <input data-autofocus={p.autoFocus || undefined} {...p} className={`field ${className}`} />
export const Textarea = ({ className = '', rows = 4, ...p }: ComponentProps<'textarea'>) => <textarea rows={rows} {...p} className={`field ${className}`} />
export const Select = ({ className = '', ...p }: ComponentProps<'select'>) => <select {...p} className={`field ${className}`} />
export const Check = ({ label, hint, className = '', ...p }: ComponentProps<'input'> & { label: ReactNode; hint?: ReactNode }) => <label className={`flex min-h-11 cursor-pointer items-start gap-3 py-2 ${className}`}><input type="checkbox" {...p} className="mt-0.5 size-5 shrink-0" /><span className="text-[.9375rem]">{label}{hint && <span className="block text-sm text-muted">{hint}</span>}</span></label>

export function Stepper({ value, onChange, min = 1, max, label = 'Quantity', disabled }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label?: string; disabled?: boolean }) {
  const [text, setText] = useState(String(value)); useEffect(() => setText(String(value)), [value])
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(Math.max(max, min), n))
  const commit = () => { const n = clamp(Math.round(Number(text)) || min); setText(String(n)); if (n !== value) onChange(n) }
  return <div className="inline-flex h-12 items-stretch rounded-md border border-line-strong bg-card md:h-11">
    <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))} className="grid w-11 place-items-center disabled:opacity-35"><Minus className="size-4" /></button>
    <input aria-label={label} inputMode="numeric" disabled={disabled} value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), commit())} className="tnum w-12 bg-transparent text-center text-base font-semibold" />
    <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={disabled || (max !== undefined && value >= max)} onClick={() => onChange(clamp(value + 1))} className="grid w-11 place-items-center disabled:opacity-35"><Plus className="size-4" /></button>
  </div>
}
const SIDE = {
  center: 'm-auto max-h-[92dvh] w-[min(40rem,calc(100vw-1.5rem))] rounded-lg max-md:mb-0 max-md:mt-auto max-md:w-full max-md:rounded-b-none max-md:animate-[sheet-up_.28s_var(--ease-out)] md:animate-[fade_.18s]',
  wide: 'm-auto max-h-[92dvh] w-[min(60rem,calc(100vw-1.5rem))] rounded-lg max-md:mb-0 max-md:mt-auto max-md:w-full max-md:rounded-b-none max-md:animate-[sheet-up_.28s_var(--ease-out)] md:animate-[fade_.18s]',
  left: 'mr-auto ml-0 my-0 h-dvh w-[min(24rem,88vw)] animate-[slide-left_.28s_var(--ease-out)]', right: 'ml-auto mr-0 my-0 h-dvh w-[min(26rem,100vw)] animate-[slide-right_.28s_var(--ease-out)]',
}
/** Native modal dialog: focus trap, Escape and inert background come from the browser. Bottom sheet on phones. */
export function Modal({ open, onClose, title, children, footer, side = 'center' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; side?: keyof typeof SIDE }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  // showModal() moves the focus to Close, so the field that asked for it gets it back. Closing returns it to whatever opened the dialog.
  useEffect(() => {
    const d = ref.current; if (!open || !d) return
    const opener = document.activeElement; if (!d.open) d.showModal(); d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => { const left = document.activeElement; d.close(); if (opener instanceof HTMLElement && opener.isConnected && (!left || left === document.body || d.contains(left))) opener.focus({ preventScroll: true }) }
  }, [open])
  if (!open) return null
  return <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => e.target === e.currentTarget && onClose()} className={`overflow-hidden bg-paper p-0 shadow-pop ${SIDE[side]}`}>
    <div className="flex h-full max-h-[inherit] flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line py-2 pr-2 pl-5"><h2 id={id} className="text-lg">{title}</h2><IconButton label="Close" onClick={onClose}><X className="size-5" /></IconButton></header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
      {footer && <footer className="pb-safe flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-paper px-5 pt-4 sm:flex-row sm:justify-end">{footer}</footer>}
    </div></dialog>
}
export function Confirm({ open, ...p }: ConfirmProps & { open: boolean }) { return open ? <Asking {...p} /> : null }
type ConfirmProps = { onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; action: string; busy?: boolean; /** Asks a second time, by typing DELETE. */ twice?: boolean; /** Stops here: the body says why. */ blocked?: boolean }
function Asking({ onClose, onConfirm, title, body, action, busy, twice, blocked }: ConfirmProps) {
  const [sure, setSure] = useState(!twice), [word, setWord] = useState(''), last = twice && sure, ok = !last || word.trim().toUpperCase() === 'DELETE'
  return <Modal open onClose={onClose} title={last ? 'Are you sure?' : title} footer={<><Button variant="quiet" onClick={onClose}>{blocked ? 'Close' : 'Keep it'}</Button>{!blocked && <Button key={String(sure)} variant="danger" busy={busy} disabled={!ok} onClick={() => (sure ? onConfirm() : setSure(true))}>{sure ? action : 'Continue'}</Button>}</>}>
    {last ? <Field label="Type DELETE to confirm"><Input autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (ok && !busy) onConfirm() }} /></Field> : <div className="text-muted">{body}</div>}</Modal>
}
const TONE: Record<string, string> = { ok: 'bg-ok/12 text-ok-deep', warn: 'bg-warn/16 text-warn-deep', bad: 'bg-bad/10 text-bad-deep', plain: 'bg-sand text-muted', ink: 'bg-ink text-white' }
const STATUS: Record<string, string> = { active: 'ok', available: 'ok', paid: 'ok', confirmed: 'ok', delivered: 'ok', approved: 'ok', received: 'ok', completed: 'ok', converted: 'ok', pending: 'warn', requested: 'warn', in_review: 'warn', reserved: 'warn', unpaid: 'warn', partially_received: 'warn', processing: 'warn', cancelled: 'bad', rejected: 'bad', damaged: 'bad', failed: 'bad', sent: 'ink', dispatched: 'ink' }
export const Badge = ({ tone = 'plain', children }: { tone?: string; children: ReactNode }) => <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-[.8125rem] font-medium whitespace-nowrap ${TONE[tone]}`}>{children}</span>
export const Status = ({ value }: { value: string }) => <Badge tone={STATUS[value] ?? 'plain'}>{humanize(value)}</Badge>
export const Skeleton = ({ className = '' }: { className?: string }) => <div aria-hidden className={`animate-pulse rounded-md bg-sand ${className}`} />
export const Loading = () => <div role="status" className="grid min-h-60 place-items-center"><LoaderCircle className="size-6 animate-spin text-soft" /><span className="sr-only">Loading</span></div>
export const Empty = ({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) => <div className="grid justify-items-center gap-3 rounded-md border border-dashed border-line-strong px-6 py-14 text-center">{icon && <span className="text-soft">{icon}</span>}<h2 className="text-xl">{title}</h2>{body && <p className="max-w-md text-muted">{body}</p>}{action && <div className="mt-2">{action}</div>}</div>
export const ErrorBox = ({ error, retry }: { error: unknown; retry?: () => void }) => <div role="alert" className="rounded-r-md border-l-2 border-bad bg-card p-5"><p className="font-semibold">This did not load</p><p className="mt-1 text-muted">{errorText(error)}</p>{retry && <Button variant="quiet" size="sm" className="mt-4" onClick={retry}>Try again</Button>}</div>
export function Pager({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (n: number) => void }) {
  if (pageCount <= 1) return null
  return <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3"><IconButton label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className="overflow-hidden rounded-md border border-line-strong bg-card"><ChevronLeft className="size-5" /></IconButton><span className="tnum text-sm text-muted">Page {page} of {pageCount}</span><IconButton label="Next page" disabled={page >= pageCount} onClick={() => onPage(page + 1)} className="overflow-hidden rounded-md border border-line-strong bg-card"><ChevronRight className="size-5" /></IconButton></nav>
}
export function Toasts() {
  const { list, drop } = useToasts()
  return <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-[max(5.5rem,env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 md:right-6 md:bottom-6 md:left-auto md:items-end">{list.map((t) => <div key={t.id} className={`pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-md py-1.5 pr-1.5 pl-4 text-[.9375rem] text-white shadow-pop animate-[fade_.2s] ${t.tone === 'bad' ? 'bg-bad-deep' : 'bg-ink'}`}><span className="flex-1 py-2">{t.text}</span>{t.action && <Link to={t.action.to} onClick={() => drop(t.id)} className="shrink-0 px-2 py-2.5 font-semibold underline underline-offset-4">{t.action.label}</Link>}<button type="button" aria-label="Dismiss" onClick={() => drop(t.id)} className="grid size-11 place-items-center"><X className="size-4" /></button></div>)}</div>
}
export const Rating = ({ value }: { value: number }) => <span role="img" aria-label={`${value} out of 5`} className="tracking-widest text-clay">{'★'.repeat(Math.round(value))}<span className="text-line-strong">{'★'.repeat(5 - Math.round(value))}</span></span>
