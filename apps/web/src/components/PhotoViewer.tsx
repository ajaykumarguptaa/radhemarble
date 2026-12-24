/** Full-screen photos: the whole picture first, then 2.5 times closer. Loaded on its own when somebody opens one. */
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { Image } from '@/lib/types'
import { Img } from './Img'
import { still } from './motion'

export type Shot = { image: Image | null; alt: string; title: string; lines?: string[]; price?: string; note?: string; badge?: ReactNode; actions?: ReactNode }
export type ViewerProps = { shots: Shot[]; index: number; onIndex: (n: number) => void; onClose: () => void; from?: { rect: DOMRect; src: string } }
const NEAR = 2.5, FAR = 5, EASE = 'cubic-bezier(.2,.7,.2,1)', control = 'grid size-11 shrink-0 place-items-center rounded-md transition-colors hover:bg-white/15 aria-disabled:opacity-40'
type Size = { w: number; h: number }

export function PhotoViewer({ shots, index, onIndex, onClose, from }: ViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null), ground = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), id = useId()
  const [size, setSize] = useState<Size | null>(null), [ratios, setRatios] = useState<Record<string, number>>({}), [scale, setScale] = useState(1), [sharp, setSharp] = useState(-1), [pinched, setPinched] = useState(false)
  const shot = shots[index]!, url = shot.image?.url ?? '', k = url ? scale : 1, zoomed = k > 1, many = shots.length > 1, first = useRef(index), done = useRef(false), leaving = useRef(0), shown = useRef(false), last = useRef(index), was = useRef(1), smooth = useRef(true)
  const at = useRef({ x: 0, y: 0, fx: .5, fy: .5 }), down = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null), moved = useRef(false), tap = useRef({ t: 0, x: 0, y: 0 })
  const ratio = ratios[url] ?? (shot.image?.width && shot.image.height ? shot.image.width / shot.image.height : 1.6), fit = size && { w: Math.min(size.w, size.h * ratio), h: Math.min(size.h, size.w / ratio) }
  /** Every finger on the photo, and how two of them started. */
  const fingers = useRef(new Map<number, { x: number; y: number }>()), pair = useRef<{ gap: number; k: number } | null>(null), speed = useRef({ x: 0, y: 0, t: 0 }), glide = useRef(0)

  const finish = useCallback(() => { if (done.current) return; done.current = true; clearTimeout(leaving.current); dialog.current?.close(); onClose() }, [onClose])
  const leave = () => {
    const d = dialog.current
    if (!d || leaving.current || done.current) return
    if (still()) { finish(); return }
    // The timer is there in case the animation never reports back.
    leaving.current = window.setTimeout(finish, 250); d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = finish
  }
  useLayoutEffect(() => {
    const d = dialog.current!, el = stage.current!, view = window.visualViewport
    if (!d.open) d.showModal()
    el.focus({ preventScroll: true })
    const measure = () => setSize((s) => { const w = el.offsetWidth, h = el.offsetHeight; return s && s.w === w && s.h === h ? s : { w, h } }), pinch = () => setPinched((view?.scale ?? 1) > 1.01)
    const ro = new ResizeObserver(measure); ro.observe(el); measure(); view?.addEventListener('resize', pinch)
    return () => { cancelAnimationFrame(glide.current); ro.disconnect(); view?.removeEventListener('resize', pinch); clearTimeout(leaving.current); leaving.current = 0; d.close() }
  }, [])
  // Grows out of the thumbnail that was pressed.
  useLayoutEffect(() => {
    if (!size || shown.current) return
    shown.current = true
    const el = box.current!, b = el.getBoundingClientRect(); if (still()) return
    ground.current!.animate([{ opacity: 0 }, { opacity: 1 }], 200)
    if (from && b.width) el.animate([{ transform: `translate(${from.rect.x + from.rect.width / 2 - b.x - b.width / 2}px, ${from.rect.y + from.rect.height / 2 - b.y - b.height / 2}px) scale(${from.rect.width / b.width})` }, { transform: 'none' }], { duration: 320, easing: EASE })
  }, [size, from])
  // The next photo keeps the zoom and the place, so two slabs can be compared.
  useLayoutEffect(() => {
    if (last.current === index) return
    const way = index > last.current ? 1 : -1; last.current = index; setSharp(-1)
    if (!still()) box.current?.animate([{ transform: `translateX(${24 * way}px)`, opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE })
  }, [index])
  /** Scrolls so that the held point of the photo lies under the finger. */
  const hold = () => { const el = stage.current!, r = box.current!.getBoundingClientRect(), p = at.current; el.scrollLeft += r.left + p.fx * r.width - p.x; el.scrollTop += r.top + p.fy * r.height - p.y }
  useLayoutEffect(() => {
    if (was.current === k) return
    const b = box.current!, p = at.current, before = was.current; was.current = k
    hold(); if (k === 1) setSharp(-1)
    if (!smooth.current || still()) return
    b.style.transformOrigin = `${p.fx * 100}% ${p.fy * 100}%`
    b.animate([{ transform: `scale(${before / k})` }, { transform: 'none' }], { duration: k > 1 ? 300 : 220, easing: EASE })
  }, [k])
  const grab = (x: number, y: number) => { const b = box.current!.getBoundingClientRect(), part = (n: number) => Math.min(1, Math.max(0, n)); at.current = { x, y, fx: part((x - b.left) / b.width), fy: part((y - b.top) / b.height) } }
  const zoom = (to: boolean, x?: number, y?: number) => {
    if (to === zoomed || !url) return
    const s = stage.current!.getBoundingClientRect(); cancelAnimationFrame(glide.current); smooth.current = true
    grab(x ?? s.left + s.width / 2, y ?? s.top + s.height / 2); setScale(to ? NEAR : 1)
  }
  // The address changes first and the photo a moment later, so quick presses count from where they are heading.
  const aim = useRef(index); useLayoutEffect(() => { aim.current = index }, [index])
  const go = (n: number) => { if (n >= 0 && n < shots.length && n !== aim.current) { aim.current = n; onIndex(n) } }, turn = (n: number) => go(aim.current + n)
  const atEdge = (side: number) => { const el = stage.current!; return side > 0 ? el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 : el.scrollLeft <= 0 }
  const key = (e: KeyboardEvent) => {
    // Ctrl and Cmd belong to the browser: its own zoom must keep working.
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const side = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, rise = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (side && !zoomed) turn(side)
    else if (zoomed && side && atEdge(side)) { if (!e.repeat) turn(side) }
    else if (zoomed && (side || rise)) stage.current!.scrollBy({ left: side * 90, top: rise * 90, behavior: still() ? 'auto' : 'smooth' })
    else if (e.key === '+' || e.key === '=') zoom(true)
    else if (e.key === '-' || e.key === '0') zoom(false)
    else if (e.key === 'Enter' && !(e.target as Element).closest('a, button')) zoom(!zoomed)
    else return
    e.preventDefault()
  }
  // The photo does its own panning and pinching. If the browser panned, it would take the fingers away before a pinch could start.
  const from1 = (id: number, x: number, y: number) => { const el = stage.current!; down.current = { id, x, y, left: el.scrollLeft, top: el.scrollTop }; speed.current = { x: 0, y: 0, t: 0 } }
  const two = () => { const [a, b] = [...fingers.current.values()]; return { gap: Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } }
  const press = (e: PointerEvent) => {
    if (e.button || pinched) return
    cancelAnimationFrame(glide.current)
    if (e.isPrimary) { fingers.current.clear(); pair.current = null; moved.current = false }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size === 1) from1(e.pointerId, e.clientX, e.clientY)
    else if (fingers.current.size === 2 && url) { const t = two(); down.current = null; moved.current = true; pair.current = { gap: t.gap, k }; grab(t.x, t.y) }
  }
  const drag = (e: PointerEvent) => {
    const f = fingers.current.get(e.pointerId), el = stage.current!, d = down.current
    if (!f) return
    const vx = e.clientX - f.x, vy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY
    if (pair.current && fingers.current.size === 2) { const t = two(), p = pair.current; at.current = { ...at.current, x: t.x, y: t.y }; smooth.current = false; setScale(Math.min(FAR, Math.max(1, p.k * t.gap / p.gap))); hold(); return }
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!moved.current && Math.hypot(dx, dy) > 6) { moved.current = true; el.setPointerCapture(e.pointerId) }
    if (zoomed && moved.current) { el.scrollLeft = d.left - dx; el.scrollTop = d.top - dy; speed.current = { x: vx, y: vy, t: e.timeStamp } }
  }
  const lift = (e: PointerEvent, lost?: boolean) => {
    const d = down.current
    if (!fingers.current.delete(e.pointerId)) return
    if (pair.current) {
      pair.current = null; down.current = null
      // Almost back to the whole photo means the whole photo. The finger that stays goes on panning.
      if (k > 1 && k < 1.12) { smooth.current = true; setScale(1) } else for (const [id, f] of fingers.current) from1(id, f.x, f.y)
      return
    }
    down.current = null
    if (lost || !d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    if (!zoomed) { if (Math.abs(dx) > 48 && Math.abs(e.clientY - d.y) < 40) turn(dx < 0 ? 1 : -1); return }
    if (e.pointerType === 'mouse' || still() || e.timeStamp - speed.current.t > 60) return
    let { x, y } = speed.current; const run = () => { stage.current?.scrollBy(-x, -y); x *= .94; y *= .94; if (Math.hypot(x, y) > .6) glide.current = requestAnimationFrame(run) }; run()
  }
  const click = (e: { clientX: number; clientY: number; timeStamp: number }) => {
    if (moved.current) { moved.current = false; return }
    const p = tap.current, twice = e.timeStamp - p.t < 350 && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 30
    tap.current = twice ? { t: 0, x: 0, y: 0 } : { t: e.timeStamp, x: e.clientX, y: e.clientY }
    if (twice) zoom(!zoomed, e.clientX, e.clientY)
  }
  // The second half of the double click that opened this is not meant for what now lies under it.
  const born = useRef(performance.now()), begun = useRef(false)
  const early = (e: MouseEvent) => { if (e.detail < 2) begun.current = performance.now() - born.current > 350 || e.detail === 0; if (!begun.current) { e.preventDefault(); e.stopPropagation() } }
  const [ready, setReady] = useState(''), next = shots[index + 1]?.image, thrifty = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData, details = shot.lines?.length || shot.price || shot.badge || shot.actions
  const loaded = (e: { target: EventTarget }) => { const i = e.target as HTMLImageElement; if (i.dataset.under || !i.naturalWidth) return; setReady(url); const r = i.naturalWidth / i.naturalHeight; setRatios((x) => (Math.abs((x[url] ?? 0) - r) < .005 ? x : { ...x, [url]: r })) }
  const step = (n: number, label: string, side: string, Icon: typeof X) => <button type="button" aria-label={label} aria-disabled={!shots[index + n]} onClick={() => turn(n)} className={`${control} absolute bottom-2 bg-ink/80 md:top-1/2 md:bottom-auto md:-translate-y-1/2 ${side}`}><Icon aria-hidden className="size-6" /></button>
  return <dialog ref={dialog} aria-labelledby={id} onKeyDown={key} onClickCapture={early} onCancel={(e) => { e.preventDefault(); leave() }} onClose={() => { if (!dialog.current?.open) finish() }} className="viewer fixed inset-0 m-0 h-dvh w-full overflow-hidden bg-transparent p-0 text-white open:grid open:grid-rows-[auto_minmax(0,1fr)_auto]">
    <div ref={ground} aria-hidden className="absolute inset-0 -z-10 bg-ink" />
    <header className="flex min-h-14 items-center gap-1 pt-[env(safe-area-inset-top)] pr-2 pl-4"><h2 id={id} className="min-w-0 flex-1 truncate text-lg">{shot.title}</h2>{many && <span aria-hidden className="tnum shrink-0 px-2 text-sm text-white/80">{index + 1} / {shots.length}</span>}<span aria-live="polite" className="sr-only">{many ? `${shot.title}, ${index + 1} of ${shots.length}` : ''}</span>
      {url && <button type="button" aria-pressed={zoomed} aria-label={zoomed ? 'Zoom out' : 'Zoom in'} onClick={() => zoom(!zoomed)} className={control}>{zoomed ? <ZoomOut aria-hidden className="size-5" /> : <ZoomIn aria-hidden className="size-5" />}</button>}<button type="button" aria-label="Close" onClick={leave} className={control}><X aria-hidden className="size-5" /></button></header>
    <div className="relative min-h-0"><div ref={stage} tabIndex={0} role="group" aria-label={`Photo: ${shot.alt}`} onPointerDown={press} onPointerMove={drag} onPointerUp={lift} onPointerCancel={(e) => lift(e, true)} onDragStart={(e) => e.preventDefault()} onClick={click} className={`absolute inset-0 flex -outline-offset-2 select-none ${`${zoomed ? 'viewer-near overflow-auto' : 'viewer-fit overflow-hidden'} ${pinched ? 'viewer-free' : ''}`}`}>
      {/* No transition: under reduced motion the global rule turns every size change into a very short one, and the zoom would measure the old size. */}
      <div ref={box} onLoadCapture={loaded} className="relative m-auto shrink-0 transition-none" style={fit ? { width: fit.w * k, height: fit.h * k } : { width: '100%', aspectRatio: ratio }}>
        {from?.src && index === first.current && ready !== url && <img data-under="1" src={from.src} alt="" className="absolute inset-0 size-full object-cover" />}
        <Img key={url} image={shot.image} alt={shot.alt} sizes="100vw" eager fit="contain" className={`absolute inset-0 size-full ${url ? '!bg-transparent' : ''}`} />
        {/* The larger file lies on top once it is here. */}
        {zoomed && <div aria-hidden onLoadCapture={() => setSharp(index)} className={sharp === index ? '' : 'opacity-0'}><Img image={shot.image} alt="" sizes="250vw" eager fit="contain" className="absolute inset-0 size-full !bg-transparent" /></div>}</div></div>
      {many && <>{step(-1, 'Previous photo', 'left-3', ChevronLeft)}{step(1, 'Next photo', 'right-3', ChevronRight)}</>}</div>
    {details ? <footer className="pb-safe max-h-[45dvh] overflow-y-auto px-4 pt-3 sm:flex sm:items-end sm:justify-between sm:gap-6"><div className="tnum">{shot.lines?.map((x) => <p key={x} className="text-[.9375rem] text-white/80">{x}</p>)}{shot.price && <p className="mt-0.5 text-lg font-semibold">{shot.price} {shot.note && <span className="text-sm font-normal text-white/80">{shot.note}</span>}</p>}{shot.badge && <p className="mt-1.5">{shot.badge}</p>}</div>{shot.actions && <div className="mt-3 flex flex-wrap gap-2 *:flex-auto *:whitespace-nowrap sm:mt-0 sm:justify-end sm:*:flex-none">{shot.actions}</div>}</footer>
      : many ? <div className="pb-safe hidden justify-center gap-3 px-4 pt-3 md:flex">{shots.map((x, n) => <button key={n} type="button" aria-label={`Photo ${n + 1}`} aria-current={n === index} onClick={() => go(n)} className={`w-16 shrink-0 rounded-sm transition-transform duration-150 active:scale-95 ${n === index ? 'outline-2 outline-offset-2 outline-white' : 'opacity-60 hover:opacity-100'}`}><Img image={x.image} alt="" ratio={1} sizes="64px" className="w-full rounded-sm" /></button>)}</div> : <div />}
    {next && ready === url && !thrifty && <div hidden><Img image={next} alt="" sizes="100vw" eager priority={false} /></div>}
  </dialog>
}
