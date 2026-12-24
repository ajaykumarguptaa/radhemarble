import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { still } from './motion'
import { useHidesChat } from '@/lib/hides-chat'

/** Where the row rests for each photo. */
const stops = (el: HTMLElement) => { const pad = parseFloat(getComputedStyle(el).paddingLeft), room = el.scrollWidth - el.clientWidth; return [...new Set([...el.children].map((c) => Math.min(room, Math.max(0, (c as HTMLElement).offsetLeft - pad))))] }
const nearest = (list: number[], x: number) => list.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a), 0)
/** A mouse can take hold of the row and throw it. Touch and trackpads already scroll by themselves. */
function draggable(el: HTMLElement) {
  let from: { x: number; left: number } | undefined, last = { x: 0, t: 0 }, speed = 0, moved = false, back = 0
  const down = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || e.button || el.scrollWidth - el.clientWidth < 2) return; clearTimeout(back); from = { x: e.clientX, left: el.scrollLeft }; last = { x: e.clientX, t: e.timeStamp }; speed = 0; moved = false }
  const move = (e: PointerEvent) => {
    if (!from) return
    if (!moved) { if (Math.abs(e.clientX - from.x) < 6) return; moved = true; el.style.scrollSnapType = 'none'; el.dataset.held = '' }
    if (e.timeStamp > last.t) speed = .7 * ((last.x - e.clientX) / (e.timeStamp - last.t)) + .3 * speed
    last = { x: e.clientX, t: e.timeStamp }; el.scrollLeft = from.left + from.x - e.clientX
  }
  const up = (e: PointerEvent) => {
    if (!from) return
    from = undefined; if (!moved) return
    delete el.dataset.held; const thrown = e.timeStamp - last.t < 80 ? speed * 220 : 0
    el.scrollTo({ left: nearest(stops(el), el.scrollLeft + thrown), behavior: still() ? 'auto' : 'smooth' }); back = window.setTimeout(() => { el.style.scrollSnapType = '' }, 700)
  }
  // Letting go over a link must not open it, and the browser must not drag the picture away.
  const click = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false } }, ghost = (e: DragEvent) => { if (el.scrollWidth - el.clientWidth > 1) e.preventDefault() }
  el.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); el.addEventListener('click', click, true); el.addEventListener('dragstart', ghost)
  return () => { clearTimeout(back); el.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); el.removeEventListener('click', click, true); el.removeEventListener('dragstart', ghost) }
}

/** Goes around a `.scroller` and shows how much of the row is left. `head` receives the previous and next buttons, or nothing when the whole row fits. */
export function Rail({ label, head, line = '', children }: { label: string; head?: (arrows: ReactNode) => ReactNode; line?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), bar = useRef<HTMLElement>(null), arrows = useRef<HTMLDivElement>(null), [at, setAt] = useState({ fits: true, start: true, end: true })
  useHidesChat(arrows, !at.fits)
  const row = () => box.current?.querySelector<HTMLElement>('.scroller')
  useEffect(() => {
    const el = row()
    if (!el) return
    const read = () => {
      const room = el.scrollWidth - el.clientWidth, now = { fits: room < 2, start: el.scrollLeft < 2, end: el.scrollLeft > room - 2 }
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, (el.scrollLeft + el.clientWidth) / el.scrollWidth)})`
      setAt((o) => (o.fits === now.fits && o.start === now.start && o.end === now.end ? o : now))
    }
    const ro = new ResizeObserver(read); ro.observe(el); for (const x of el.children) ro.observe(x)
    el.addEventListener('scroll', read, { passive: true })
    const free = draggable(el)
    return () => { free(); ro.disconnect(); el.removeEventListener('scroll', read) }
  }, [])
  const go = (way: 1 | -1) => {
    const el = row(); if (!el) return
    // As many photos as fit, so none is skipped, and always onto a photo's edge.
    const list = stops(el), i = list.indexOf(nearest(list, el.scrollLeft)), step = (el.children[1] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft, n = Math.max(1, Math.floor((el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft)) / step))
    el.scrollTo({ left: list[Math.min(list.length - 1, Math.max(0, i + way * n))]!, behavior: still() ? 'auto' : 'smooth' })
  }
  // aria-disabled, not disabled: a button that switches itself off would drop the keyboard's place.
  const arrow = (way: 1 | -1, off: boolean) => <button type="button" aria-label={way < 0 ? 'Previous photos' : 'Next photos'} aria-disabled={off} onClick={() => { if (!off) go(way) }} className={`rail-arrow grid size-11 place-items-center rounded-md border border-line-strong ${off ? 'cursor-default! opacity-40' : 'hover:border-ink'}`}>{way < 0 ? <ChevronLeft aria-hidden className="size-5" /> : <ChevronRight aria-hidden className="size-5" />}</button>
  return <div ref={box} role="group" aria-label={label}>{head?.(at.fits ? null : <div ref={arrows} className="hidden gap-2 md:flex">{arrow(-1, at.start)}{arrow(1, at.end)}</div>)}{children}
    <div aria-hidden className={`mt-5 h-0.5 overflow-hidden rounded-full bg-line-strong/60 ${at.fits ? 'invisible' : ''} ${line}`}><i ref={bar} className="block size-full origin-left bg-clay" /></div></div>
}
