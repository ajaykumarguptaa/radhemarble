/**
 * Text and scroll animation for the public website, in the manner of React Bits, built on GSAP.
 * Rules: real text is in the page from the start; the split markup is removed once an effect ends;
 * people who ask for reduced motion get none; if the engine is slow to load, content simply appears.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from 'react'
type Engine = typeof import('@/lib/engine')
let loading: Promise<Engine> | undefined
/** Lines are measured, so the fonts must be in before anything is split. */
const engine = () => (loading ??= Promise.all([import('@/lib/engine'), document.fonts.ready]).then(([e]) => e).catch((e) => { loading = undefined; throw e }))
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const PATIENCE = 1500

/** Hides the element until it enters the screen, then plays once. `play` returns its own undo. */
function useEntrance(ref: RefObject<HTMLElement | null>, play: (e: Engine, el: HTMLElement) => () => void, key: unknown) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !key || still()) return
    let undo = () => {}, live = true
    const show = () => el.removeAttribute('data-motion'), giveUp = () => { live = false; io.disconnect(); show() }
    const io = new IntersectionObserver(([x]) => {
      if (!x!.isIntersecting) { if (x!.boundingClientRect.top < 0) giveUp(); return }
      io.disconnect()
      const late = setTimeout(giveUp, PATIENCE)
      engine().then((e) => { clearTimeout(late); if (live) { undo = play(e, el); show() } }, giveUp)
    }, { rootMargin: '0px 0px -6% 0px' })
    el.setAttribute('data-motion', ''); io.observe(el)
    return () => { live = false; io.disconnect(); undo(); show() }
  }, [key])
}
type Tag = 'h1' | 'h2' | 'h3' | 'p' | 'span'
export type Effect = 'chars' | 'lines' | 'blur'
/** chars: letters rise one by one. lines: whole lines rise from behind an edge. blur: words come into focus. */
export function AnimatedText({ as: T = 'h2', text, effect = 'lines', className, delay = 0 }: { as?: Tag; text?: string | null; effect?: Effect; className?: string; delay?: number }) {
  const ref = useRef<HTMLElement>(null)
  useEntrance(ref, ({ gsap, SplitText }, el) => {
    const blur = effect === 'blur', split = SplitText.create(el, {
      type: blur ? 'words' : effect === 'chars' ? 'lines,words,chars' : 'lines', mask: blur ? undefined : 'lines', linesClass: 'split-line', reduceWhiteSpace: false, autoSplit: !blur, aria: /^H/.test(el.tagName) ? 'auto' : 'none',
      onSplit: (s) => {
        const bits = blur ? s.words : effect === 'chars' ? s.chars : s.lines, spread = Math.min(blur ? .7 : .55, bits.length * (blur ? .03 : effect === 'chars' ? .022 : .1))
        return gsap.from(bits, { ...(blur ? { opacity: 0, y: 12, filter: 'blur(8px)', duration: .7, ease: 'power2.out' } : { yPercent: 115, duration: .95, ease: 'power4.out' }), delay, stagger: { amount: spread }, onComplete: () => { s.revert() } })
      },
    })
    return () => split.revert()
  }, text)
  // A new text gets a new element, so React never meets the split markup.
  return <T key={text} ref={ref as Ref<never>} className={className}>{text}</T>
}
/** The shop's mark in the header: the four tiles are laid one by one and the name rises. Every so often, or under the mouse, the tiles turn and a wave of clay runs through the letters. */
export function LiveLogo({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEntrance(ref, ({ gsap, SplitText }, el) => {
    const mark = el.querySelector('svg'), tiles = el.querySelectorAll('svg path'), text = el.querySelector<HTMLElement>('[data-name]'), image = el.querySelector('img'), link = el.closest('a')
    let split: ReturnType<typeof SplitText.create> | undefined, run: ReturnType<typeof gsap.timeline> | undefined
    const letters = () => { split = text ? SplitText.create(text, { type: 'chars', aria: 'auto' }) : undefined; return split?.chars ?? [] }
    const play = (build: (t: ReturnType<typeof gsap.timeline>) => void) => { if (run) return; run = gsap.timeline({ onComplete: () => { split?.revert(); split = undefined; run = undefined } }); build(run) }
    play((t) => {
      if (image) t.from(image, { opacity: 0, scale: .8, duration: .8, ease: 'back.out(1.6)', clearProps: 'transform,opacity' })
      if (tiles.length) t.from(tiles, { scale: 0, rotation: (i: number) => [-120, 90, -90, 120][i % 4]!, transformOrigin: '50% 50%', duration: .7, ease: 'back.out(1.7)', stagger: .11, clearProps: 'transform' })
      const l = letters(); if (l.length) t.from(l, { yPercent: 115, duration: .75, ease: 'power4.out', stagger: .035 }, .25)
    })
    const wave = () => play((t) => {
      if (image) t.to(image, { scale: 1.05, duration: .35, ease: 'power2.out', yoyo: true, repeat: 1, clearProps: 'transform' })
      if (mark) t.to(mark, { rotation: '+=90', duration: .9, ease: 'back.inOut(1.6)' }, 0)
      const l = letters(); if (l.length) t.to(l, { y: -3, color: 'var(--color-clay-deep)', duration: .26, ease: 'sine.out', stagger: { each: .045, yoyo: true, repeat: 1 } }, .1)
    })
    const timer = setInterval(() => { if (!document.hidden) wave() }, 8000)
    link?.addEventListener('pointerenter', wave)
    return () => { clearInterval(timer); link?.removeEventListener('pointerenter', wave); run?.kill(); split?.revert(); gsap.set([mark, image, ...tiles].filter(Boolean), { clearProps: 'all' }) }
  }, name)
  return <span key={name} ref={ref} className="block min-w-0">{children}</span>
}
/** Words darken as the reader scrolls through them. */
export function ScrollReveal({ text, className }: { text?: string | null; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !text || still()) return
    let undo = () => {}, live = true
    engine().then(({ gsap, SplitText }) => {
      // Already read: leave it alone.
      if (!live || el.getBoundingClientRect().top < innerHeight * .5) return
      const split = SplitText.create(el, { type: 'words', reduceWhiteSpace: false, aria: 'none' })
      const t = gsap.from(split.words, { opacity: .22, ease: 'none', stagger: .1, scrollTrigger: { trigger: el, start: 'top 88%', end: 'bottom 58%', scrub: .4 }, onComplete: () => undo() })
      undo = () => { undo = () => {}; t.scrollTrigger?.kill(); t.kill(); split.revert() }
    }, () => {})
    return () => { live = false; undo() }
  }, [text])
  return <p key={text} ref={ref} className={className}>{text}</p>
}
/** Cards arrive as they are reached: the photo unveils upwards while it settles back, then the words follow. Anything without a photo rises. */
function arrive({ gsap }: Engine, cards: Element[]) {
  const t = gsap.timeline()
  cards.forEach((card, i) => {
    const photo = card.querySelector<HTMLElement>('.card-photo'), at = Math.min(i, 7) * .08
    if (!photo) { t.from(card, { y: 26, opacity: 0, duration: .8, ease: 'power3.out', clearProps: 'transform,opacity' }, at); return }
    const r = getComputedStyle(photo).borderTopLeftRadius, words = [...photo.parentElement!.children].filter((x) => x !== photo)
    t.fromTo(photo, { clipPath: `inset(100% 0% 0% 0% round ${r})` }, { clipPath: `inset(0% 0% 0% 0% round ${r})`, duration: 1.1, ease: 'expo.out', clearProps: 'clipPath' }, at)
    const img = photo.querySelector('img'); if (img) t.from(img, { scale: 1.3, duration: 1.4, ease: 'expo.out', clearProps: 'transform' }, at)
    if (words.length) t.from(words, { y: 16, opacity: 0, duration: .7, ease: 'power3.out', stagger: .05, clearProps: 'transform,opacity' }, at + .3)
  })
  return t
}
export function Stagger({ as: T = 'div', className, children }: { as?: 'div' | 'ul' | 'dl'; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEntrance(ref, (e, el) => {
    const runs: { revert: () => unknown }[] = [], show = (x: Element) => x.removeAttribute('data-motion')
    // A row that swipes sideways arrives whole, so nothing further along is left hidden.
    if (el.scrollWidth > el.clientWidth + 1) { const t = arrive(e, [...el.children]); return () => { t.revert() } }
    // Each row waits for its own turn; a card already scrolled past just appears.
    const io = new IntersectionObserver((list) => {
      const now = list.filter((x) => x.isIntersecting).map((x) => x.target), past = list.filter((x) => !x.isIntersecting && x.boundingClientRect.bottom < 0).map((x) => x.target)
      for (const x of [...now, ...past]) io.unobserve(x)
      if (now.length) runs.push(arrive(e, now)); [...now, ...past].forEach(show)
    }, { rootMargin: '0px 0px -5% 0px' })
    for (const x of el.children) { x.setAttribute('data-motion', ''); io.observe(x) }
    return () => { io.disconnect(); runs.forEach((x) => x.revert()); [...el.children].forEach(show) }
  }, true)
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
        gsap.set(el, { transformPerspective: 900 })
        const rx = gsap.quickTo(el, 'rotationX', o), ry = gsap.quickTo(el, 'rotationY', o), ix = img && gsap.quickTo(img, 'xPercent', o), iy = img && gsap.quickTo(img, 'yPercent', o), lx = gsap.quickTo(light, 'left', { ...o, duration: .45 }), ly = gsap.quickTo(light, 'top', { ...o, duration: .45 })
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
        if (intro && scrollY < 50) gsap.from(el.firstElementChild, { scale: 1.07, duration: 1.8, ease: 'power3.out', clearProps: 'transform' })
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
