import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useHidesChat } from '@/lib/hides-chat'
import type { Image } from '@/lib/types'
import { Img, imageUrl } from './Img'
import { still } from './motion'

type Shot = { id: string; title: string; image: Pick<Image, 'url' | 'alt'> | null }
/** Places around the ring. A photo takes a place while it is round the back, so any number of photos fits. */
const PLACES = 10, STEP = (2 * Math.PI) / PLACES, FRICTION = 2.2, SLOW = 1.2, FASTEST = 15
const wrap = (n: number, m: number) => ((n % m) + m) % m
/** The photo number standing in a place while photo `front` faces the reader. */
const standing = (place: number, front: number) => front + wrap(place - front + PLACES / 2, PLACES) - PLACES / 2

/** Photos on a drum. Drag, swipe or use the arrows: it coasts, smears with its speed and clicks onto a photo. It turns by itself once, on arrival. */
export function PhotoRing({ label, shots }: { label: string; shots: Shot[] }) {
  const stage = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), turn = useRef<(way: number) => void>(() => {}), [front, setFront] = useState(0), [told, setTold] = useState(0)
  const n = shots.length, at = shots[wrap(front, n)]!, said = shots[wrap(told, n)]!
  useHidesChat(bar)
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const cards = [...el.children] as HTMLElement[], calm = still()
    let pos = 0, speed = 0, goal: number | null = 0, facing = 0, width = 0, radius = 0, frame = 0, last = 0, quiet = 0
    let held: { id: number; x: number; pos: number; moved: boolean; t: number; px: number } | undefined, dragged = false
    const draw = () => {
      const smear = calm ? 0 : Math.min(1, Math.max(0, (Math.abs(speed) - 1.5) / 6))
      cards.forEach((c, i) => {
        const turnBy = (standing(i, Math.round(pos)) - pos) * STEP, near = Math.cos(turnBy), seen = near > .12
        c.style.visibility = seen ? '' : 'hidden'; if (!seen) return
        c.style.transform = `translateZ(${-radius}px) rotateY(${turnBy}rad) translateZ(${radius}px)`; c.style.zIndex = String(Math.round(near * 100))
        ;(c.children[1] as HTMLElement).style.opacity = String(smear); (c.children[2] as HTMLElement).style.opacity = String(Math.min(.85, (1 - near) * 1.1))
      })
      const f = Math.round(pos); if (f !== facing) { facing = f; setFront(f) }
    }
    const settle = () => { clearTimeout(quiet); quiet = window.setTimeout(() => setTold(Math.round(pos)), 250) }
    const tick = (now: number) => {
      let dt = Math.min(.05, (now - last) / 1000); last = now; frame = 0
      if (!held?.moved) {
        // Small equal steps, so the spring behaves the same on a slow phone.
        for (; dt > 0; dt -= .008) {
          const h = Math.min(.008, dt)
          if (goal === null) { speed *= Math.exp(-FRICTION * h); if (Math.abs(speed) < SLOW) goal = Math.round(pos + speed * .25) } else speed += ((goal - pos) * 95 - speed * 15) * h
          pos += speed * h
        }
        if (goal !== null && Math.abs(goal - pos) < .001 && Math.abs(speed) < .02) { pos = goal; speed = 0; draw(); settle(); return }
      } else if (now - held.t > 60) speed *= .8
      draw(); frame = requestAnimationFrame(tick)
    }
    const run = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick) } }
    const to = (where: number) => { goal = where; if (calm) { pos = where; speed = 0; draw(); settle() } else run() }
    turn.current = (way) => to(Math.round(goal ?? pos) + way)

    const size = new ResizeObserver(() => { width = cards[0]!.offsetWidth; radius = (width * 1.05) / (2 * Math.tan(STEP / 2)); el.style.perspective = `${width * 3}px`; draw() }); size.observe(cards[0]!)

    const down = (e: PointerEvent) => { if (e.button || held) return; dragged = false; held = { id: e.pointerId, x: e.clientX, pos, moved: false, t: performance.now(), px: e.clientX } }
    const move = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.id) return
      if (!held.moved) { if (Math.abs(e.clientX - held.x) < 6) return; held.moved = dragged = true; held.x = e.clientX; held.pos = pos; held.px = e.clientX; speed = 0; goal = null; el.setPointerCapture(e.pointerId); el.dataset.held = '' }
      const now = performance.now(), dt = Math.max(1, now - held.t) / 1000, by = (held.px - e.clientX) / width
      speed = .6 * Math.max(-FASTEST, Math.min(FASTEST, by / dt)) + .4 * speed; held.t = now; held.px = e.clientX; pos = held.pos + (held.x - e.clientX) / width; run()
    }
    const up = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.id) return
      const was = held; held = undefined; delete el.dataset.held; if (!was.moved) return
      if (performance.now() - was.t > 90) speed = 0
      if (calm) to(Math.round(pos)); else { goal = null; run() }
    }
    // A tap on a photo at the side brings it to the front.
    const click = (e: MouseEvent) => { if (dragged) return; const i = cards.findIndex((c) => c.contains(e.target as Node)); if (i >= 0) to(standing(i, Math.round(pos))) }
    // Sideways only: up and down stays with the page.
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); pos += e.deltaX / width; speed = 0; draw(); clearTimeout(rest); rest = window.setTimeout(() => to(Math.round(pos)), 110) }
    let rest = 0
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('click', click); el.addEventListener('wheel', wheel, { passive: false })
    // One spin on arrival, ending on the first photo.
    const io = new IntersectionObserver(([x]) => { if (!x!.isIntersecting) return; io.disconnect(); if (goal !== 0 || pos || held) return; const far = n <= 8 ? n * Math.ceil(5 / n) : 8; pos = -far; speed = (far - .3) * FRICTION + SLOW; goal = null; run() }, { threshold: .35 })
    if (!calm) io.observe(el)
    return () => { cancelAnimationFrame(frame); clearTimeout(quiet); clearTimeout(rest); size.disconnect(); io.disconnect(); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('click', click); el.removeEventListener('wheel', wheel) }
  }, [n])
  const arrow = (way: 1 | -1) => <button type="button" aria-label={way < 0 ? 'Previous photo' : 'Next photo'} onClick={() => turn.current(way)} className="rail-arrow grid size-12 shrink-0 place-items-center rounded-md border border-line-strong hover:border-ink">{way < 0 ? <ChevronLeft aria-hidden className="size-5" /> : <ChevronRight aria-hidden className="size-5" />}</button>
  return <div role="group" aria-roledescription="carousel" aria-label={label}>
    {/* The caption below speaks for the photo in front; ten turning pictures would only be noise. */}
    <div ref={stage} aria-hidden className="ring-stage">{Array.from({ length: PLACES }, (_, i) => {
      const s = shots[wrap(standing(i, front), n)]!, url = s.image?.url
      return <div key={i} className="ring-card"><Img image={s.image} alt="" ratio={5 / 4} sizes="(min-width: 768px) 34rem, 74vw" className="size-full" />
        <span className="ring-smear">{url && <span><span><img src={imageUrl(url, 240, 5 / 4)} alt="" loading="lazy" decoding="async" draggable={false} /></span></span>}</span><i /></div>
    })}</div>
    <div ref={bar} className="mx-auto mt-6 flex w-fit max-w-full items-center gap-4 md:mt-8">{arrow(-1)}<p className="grid min-h-19 w-80 min-w-0 content-center text-center"><span className="line-clamp-2 font-display text-xl leading-tight">{at.title}</span><span className="tnum text-sm text-muted">{wrap(front, n) + 1} of {n}</span></p>{arrow(1)}</div>
    <p role="status" className="sr-only">Photo {wrap(told, n) + 1} of {n}: {said.image?.alt || said.title}</p>
  </div>
}
