/**
 * Text and scroll animation for the public website, in the manner of React Bits, built on GSAP.
 * Rules: real text is in the page from the start; the split markup is removed once an effect ends;
 * people who ask for reduced motion get none; if the engine is slow to load, content simply appears.
 */
import { useNavigationType } from 'react-router'
import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from 'react'
type Engine = typeof import('@/lib/engine')
let loading: Promise<Engine> | undefined, ready: Engine | undefined
/** Lines are measured, so the fonts must be in before anything is split. */
const engine = () => (loading ??= Promise.all([import('@/lib/engine'), document.fonts.ready]).then(([e]) => (ready = e)).catch((e) => { loading = undefined; throw e }))
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Fetches the engine before it is needed, so the first effect on a page does not wait for it. */
export const warmEngine = () => { if (!still()) engine().catch(() => {}) }
/** The longest anything on the first screen is held back for the engine. */
const PATIENCE = 400
/** Set once the engine has kept someone waiting: until it arrives, nothing else is held back. */
let slow = false
let popped = false
addEventListener('popstate', () => { popped = true })
/** True on a page reached with Back or Forward. It has been seen, so it is simply there again. */
const useReturned = () => useNavigationType() === 'POP' && popped

/** Hides the element until it enters the screen, then plays once. `play` returns its own undo. Only the first screen waits for the engine, and briefly; further down, an engine that is not in yet means no effect. */
function useEntrance(ref: RefObject<HTMLElement | null>, play: (e: Engine, el: HTMLElement) => () => void, key: unknown) {
  const returned = useReturned()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !key || still() || returned || (slow && !ready)) return
    let undo = () => {}, live = true, late = 0
    const show = () => el.removeAttribute('data-motion'), giveUp = () => { live = false; clearTimeout(late); io.disconnect(); show() }
    const start = (e: Engine) => { clearTimeout(late); if (live) { undo = play(e, el); show() } }
    const io = new IntersectionObserver(([x]) => {
      if (!x!.isIntersecting) { if (x!.boundingClientRect.top < 0) giveUp(); return }
      io.disconnect()
      if (ready) start(ready); else if (late) engine().then(start, giveUp); else giveUp()
    })
    if (!ready && el.getBoundingClientRect().top < innerHeight) late = window.setTimeout(() => { if (!ready) slow = true; giveUp() }, PATIENCE)
    el.setAttribute('data-motion', ''); io.observe(el)
    return () => { live = false; clearTimeout(late); io.disconnect(); undo(); show() }
  }, [key])
}
type Tag = 'h1' | 'h2' | 'h3' | 'p' | 'span'
export type Effect = 'chars' | 'lines' | 'blur'
/** chars: letters rise one by one. lines: whole lines rise from behind an edge. blur: words lift into place, softly. */
export function AnimatedText({ as: T = 'h2', text, effect = 'lines', className, delay = 0 }: { as?: Tag; text?: string | null; effect?: Effect; className?: string; delay?: number }) {
  const ref = useRef<HTMLElement>(null)
  useEntrance(ref, ({ gsap, SplitText }, el) => {
    const blur = effect === 'blur', split = SplitText.create(el, {
      type: blur ? 'words' : effect === 'chars' ? 'lines,words,chars' : 'lines', mask: blur ? undefined : 'lines', linesClass: 'split-line', reduceWhiteSpace: false, autoSplit: !blur, aria: /^H/.test(el.tagName) ? 'auto' : 'none',
      onSplit: (s) => {
        const bits = blur ? s.words : effect === 'chars' ? s.chars : s.lines, spread = Math.min(blur ? .4 : .55, bits.length * (blur ? .03 : effect === 'chars' ? .022 : .1))
        return gsap.from(bits, { ...(blur ? { opacity: 0, y: parseFloat(getComputedStyle(el).fontSize) * .6, duration: .6, ease: 'power3.out' } : { yPercent: 115, duration: .8, ease: 'power4.out' }), delay, stagger: { amount: spread }, onComplete: () => { s.revert() } })
      },
    })
    return () => split.revert()
  }, text)
  // A new text gets a new element, so React never meets the split markup.
  return <T key={text} ref={ref as Ref<never>} className={className}>{text}</T>
}
/** The shop's mark in the header: the four tiles settle one by one and the name rises. Every so often, or under the mouse, the tiles turn and a wave runs through the letters. */
export function LiveLogo({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || still()) return
    let undo = () => {}, live = true, late = false
    const show = () => el.removeAttribute('data-motion')
    // A slow engine costs the opening only: the header is never left empty, and the wave still comes.
    const wait = setTimeout(() => { late = true; show() }, PATIENCE)
    el.setAttribute('data-motion', '')
    engine().then(({ gsap, SplitText }) => {
      clearTimeout(wait)
      if (!live) return
      const mark = el.querySelector('svg'), tiles = el.querySelectorAll('svg path'), text = el.querySelector<HTMLElement>('[data-name]'), image = el.querySelector('img'), link = el.closest('a')
      let split: ReturnType<typeof SplitText.create> | undefined, run: ReturnType<typeof gsap.timeline> | undefined
      const letters = () => { split = text ? SplitText.create(text, { type: 'chars', aria: 'auto' }) : undefined; return split?.chars ?? [] }
      const play = (build: (t: ReturnType<typeof gsap.timeline>) => void) => { if (run) return; run = gsap.timeline({ onComplete: () => { split?.revert(); split = undefined; run = undefined } }); build(run) }
      if (!late) play((t) => {
        if (image) t.from(image, { opacity: .3, scale: .9, duration: .6, ease: 'power3.out', clearProps: 'transform,opacity' }, 0)
        if (tiles.length) t.from(tiles, { scale: .6, opacity: .3, rotation: (i: number) => [-90, 45, -45, 90][i % 4]!, transformOrigin: '50% 50%', duration: .5, ease: 'back.out(1.6)', stagger: .06, clearProps: 'transform,opacity' }, 0)
        const l = letters(); if (l.length) t.from(l, { yPercent: 115, duration: .5, ease: 'power4.out', stagger: { amount: .18 } }, 0)
      })
      show()
      const wave = () => play((t) => {
        if (image) t.to(image, { scale: 1.05, duration: .35, ease: 'power2.out', yoyo: true, repeat: 1, clearProps: 'transform' })
        if (mark) t.to(mark, { rotation: '+=90', duration: .9, ease: 'back.inOut(1.6)' }, 0)
        const l = letters(); if (l.length) t.to(l, { y: -3, duration: .26, ease: 'sine.out', stagger: { each: .045, yoyo: true, repeat: 1 } }, .1)
      })
      let timer = 0; const next = (ms: number) => { timer = window.setTimeout(() => { if (!document.hidden) wave(); next(20_000) }, ms) }; next(8000)
      link?.addEventListener('pointerenter', wave)
      undo = () => { clearTimeout(timer); link?.removeEventListener('pointerenter', wave); run?.kill(); split?.revert(); gsap.set([mark, image, ...tiles].filter(Boolean), { clearProps: 'all' }) }
    }, () => { clearTimeout(wait); show() })
    return () => { live = false; clearTimeout(wait); undo(); show() }
  }, [name])
  return <span key={name} ref={ref} className="block min-w-0">{children}</span>
}
/** Sets `data-wait` on something still below the screen and takes it off on arrival; the stylesheet does the rest. Without a script it is simply there. */
export function useArrival(ref: RefObject<Element | null>) {
  const returned = useReturned()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || still() || returned || el.getBoundingClientRect().top < innerHeight) return
    const show = () => { io.disconnect(); el.removeAttribute('data-wait') }
    const io = new IntersectionObserver(([x]) => { if (x!.isIntersecting || x!.boundingClientRect.top < 0) show() }, { rootMargin: '0px 0px -8% 0px' })
    el.setAttribute('data-wait', ''); io.observe(el)
    return show
  }, [ref])
}
/** A rule along the top edge, drawn like the chalk line snapped before laying tiles. Needs a positioned parent. */
export function Chalk({ className = 'bg-line-strong' }: { className?: string }) {
  const ref = useRef<HTMLElement>(null); useArrival(ref)
  return <i ref={ref} aria-hidden className={`chalk ${className}`} />
}
/** Words darken as the reader scrolls through them. */
export function ScrollReveal({ text, className }: { text?: string | null; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null), returned = useReturned()
  useEffect(() => {
    const el = ref.current
    if (!el || !text || still() || returned) return
    let undo = () => {}, live = true
    engine().then(({ gsap, SplitText }) => {
      // Already on screen: leave it alone.
      if (!live || el.getBoundingClientRect().top < innerHeight) return
      const split = SplitText.create(el, { type: 'words', reduceWhiteSpace: false, aria: 'none' })
      const t = gsap.from(split.words, { opacity: .22, ease: 'none', stagger: .1, scrollTrigger: { trigger: el, start: 'top 88%', end: 'bottom 58%', scrub: .4 }, onComplete: () => undo() })
      undo = () => { undo = () => {}; t.scrollTrigger?.kill(); t.kill(); split.revert() }
    }, () => {})
    return () => { live = false; undo() }
  }, [text])
  return <p key={text} ref={ref} className={className}>{text}</p>
}
/** The first cards of a page: the photo unveils upwards while it settles back, then the words follow. Anything without a photo rises. */
function arrive({ gsap }: Engine, cards: Element[]) {
  const t = gsap.timeline()
  cards.forEach((card, i) => {
    const photo = card.querySelector<HTMLElement>('.card-photo'), at = Math.min(i, 5) * .08
    if (!photo) { t.from(card, { y: 26, opacity: 0, duration: .8, ease: 'power3.out', clearProps: 'transform,opacity' }, at); return }
    const r = getComputedStyle(photo).borderTopLeftRadius, words = [...photo.parentElement!.children].filter((x) => x !== photo)
    t.fromTo(photo, { clipPath: `inset(100% 0% 0% 0% round ${r})` }, { clipPath: `inset(0% 0% 0% 0% round ${r})`, duration: 1.1, ease: 'expo.out', clearProps: 'clipPath' }, at)
    const img = photo.querySelector('img'); if (img) t.from(img, { scale: 1.3, duration: 1.4, ease: 'expo.out', clearProps: 'transform' }, at)
    if (words.length) t.from(words, { y: 16, opacity: 0, duration: .7, ease: 'power3.out', stagger: .05, clearProps: 'transform,opacity' }, at + .3)
  })
  return t
}
/** Cards unveil one after another, row by row, as they come onto the screen. Not again after Back, and never at the cost of waiting for them. */
export function Stagger({ as: T = 'div', className, children }: { as?: 'div' | 'ul' | 'dl'; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null), returned = useReturned()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || still() || returned) return
    const runs: { revert: () => unknown }[] = [], all = [...el.children], top = all[0]?.getBoundingClientRect().top ?? 0, wait = top < innerHeight && !(slow && !ready)
    const row = wait ? all.filter((x) => Math.abs(x.getBoundingClientRect().top - top) < 4) : [], show = () => { clearTimeout(late); row.forEach((x) => x.removeAttribute('data-motion')) }
    let live = true, held = wait, late = 0
    const unveil = (e: Engine) => { if (live && held) { held = false; runs.push(arrive(e, row)); show() } }
    if (row.length && ready) unveil(ready)
    else if (row.length) {
      row.forEach((x) => x.setAttribute('data-motion', ''))
      late = window.setTimeout(() => { held = false; slow = !ready; show() }, PATIENCE)
      engine().then(unveil, () => { held = false; show() })
    }
    // Each card further down unveils as it comes in. It is only hidden just below the screen and with the engine in hand, so nobody ever scrolls onto a blank.
    const seen = new IntersectionObserver((list) => {
      const now = list.filter((x) => x.isIntersecting).map((x) => x.target), past = list.filter((x) => !x.isIntersecting && x.boundingClientRect.bottom < 0).map((x) => x.target)
      for (const x of [...now, ...past]) seen.unobserve(x)
      if (now.length && ready) runs.push(arrive(ready, now)); [...now, ...past].forEach((x) => x.removeAttribute('data-motion'))
    })
    const io = new IntersectionObserver((list) => {
      for (const x of list) if (x.isIntersecting) { io.unobserve(x.target); if (ready && x.boundingClientRect.top >= innerHeight) { x.target.setAttribute('data-motion', ''); seen.observe(x.target) } }
    }, { rootMargin: '0px 0px 240px 0px' })
    for (const x of all) if (!row.includes(x)) io.observe(x)
    return () => { live = false; io.disconnect(); seen.disconnect(); all.forEach((x) => x.removeAttribute('data-motion')); show(); runs.forEach((x) => x.revert()) }
  }, [])
  return <T ref={ref as Ref<never>} className={className}>{children}</T>
}
/** The photo of a card. With a mouse it leans towards the pointer, the picture shifts inside it and a soft light follows. Needs a `group` parent. */
export function CardPhoto({ className = '', children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current, card = el?.closest<HTMLElement>('.group')
    if (!el || !card || still() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return
    let drop = () => {}, live = true, over = false, ready = false, move: ((x: number, y: number, snap?: boolean) => void) | undefined
    const at = (e: PointerEvent, snap?: boolean) => { const b = card.getBoundingClientRect(), p = el.getBoundingClientRect(); move?.(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - p.top) / p.height)), snap) }
    const enter = (e: PointerEvent) => {
      over = true
      if (ready) { at(e, true); return }
      ready = true
      engine().then(({ gsap }) => {
        if (!live) return
        const img = el.querySelector('img'), light = el.querySelector('.card-light'), o = { duration: .7, ease: 'power3.out' }
        gsap.set(el, { transformPerspective: 900 }); gsap.set(light, { left: 0, top: 0, xPercent: -50, yPercent: -50, x: 0, y: 0 })
        const rx = gsap.quickTo(el, 'rotationX', o), ry = gsap.quickTo(el, 'rotationY', o), ix = img && gsap.quickTo(img, 'xPercent', o), iy = img && gsap.quickTo(img, 'yPercent', o), lx = gsap.quickTo(light, 'x', { ...o, duration: .45 }), ly = gsap.quickTo(light, 'y', { ...o, duration: .45 })
        move = (x, y, snap) => { rx((.5 - y) * 9); ry((x - .5) * 11); ix?.((.5 - x) * 2.4); iy?.((.5 - y) * 2.4); const w = el.clientWidth * x, h = el.clientHeight * y; if (snap) { lx(w, w); ly(h, h) } else { lx(w); ly(h) } }
        drop = () => { gsap.killTweensOf([el, img, light]); gsap.set([el, img].filter(Boolean), { clearProps: 'transform' }) }
        rest = () => { rx(0); ry(0); ix?.(0); iy?.(0) }
        if (over) at(e, true)
      }, () => { ready = false })
    }
    let rest = () => {}
    const track = (e: PointerEvent) => at(e), leave = () => { over = false; rest() }
    card.addEventListener('pointerenter', enter); card.addEventListener('pointermove', track); card.addEventListener('pointerleave', leave)
    return () => { live = false; drop(); card.removeEventListener('pointerenter', enter); card.removeEventListener('pointermove', track); card.removeEventListener('pointerleave', leave) }
  }, [])
  return <span ref={ref} className={`card-photo relative block overflow-hidden rounded-lg bg-sand ${className}`}>{children}<i aria-hidden className="card-light" /></span>
}
/** A photo that moves a little slower than the page. The parent clips it. */
export function Drift({ children, intro }: { children: ReactNode; intro?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || still()) return
    let undo = () => {}, live = true
    engine().then(({ gsap }) => {
      if (!live) return
      const c = gsap.context(() => {
        gsap.fromTo(el, { yPercent: intro ? 0 : -5 }, { yPercent: 5, ease: 'none', scrollTrigger: { trigger: el.parentElement, start: intro ? 'top top' : 'top bottom', end: 'bottom top', scrub: true } })
      })
      undo = () => c.revert()
    }, () => {})
    return () => { live = false; undo() }
  }, [])
  return <div ref={ref} className="absolute inset-0 motion-safe:scale-[1.12]">{children}</div>
}
/** Smooth wheel scrolling for the website, and scroll positions kept right while content loads in. */
export function useSmoothScroll(path: string) {
  const scroll = useRef<ReturnType<Engine['smoothScroll']>>(null)
  useEffect(() => {
    if (still()) return
    let undo = () => {}, live = true
    engine().then((e) => {
      if (!live) return
      if (matchMedia('(pointer: fine)').matches) scroll.current = e.smoothScroll()
      let wait = 0; const ro = new ResizeObserver(() => { clearTimeout(wait); wait = window.setTimeout(() => e.ScrollTrigger.refresh(), 200) }); ro.observe(document.body)
      undo = () => { clearTimeout(wait); ro.disconnect(); scroll.current?.destroy(); scroll.current = null }
    }, () => {})
    return () => { live = false; undo() }
  }, [])
  useLayoutEffect(() => { scroll.current?.settle() }, [path])
}
