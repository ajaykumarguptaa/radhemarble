/** Everything heavy that moves. Loaded on its own after the first paint, and never in the admin. */
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger, SplitText)
/** Eases the mouse wheel. Touch, keyboard and scrollbar keep the browser's own scrolling. */
export function smoothScroll() {
  const lenis = new Lenis({ lerp: .11, autoRaf: false, /* A sideways swipe is never perfectly level. Left alone, it moves the row of photos under it. */ virtualScroll: ({ deltaX, deltaY }) => Math.abs(deltaX) <= Math.abs(deltaY), prevent: (n) => n.nodeName === 'DIALOG' || n.nodeName === 'TEXTAREA' }), raf = (t: number) => lenis.raf(t * 1000)
  lenis.on('scroll', ScrollTrigger.update); gsap.ticker.add(raf); gsap.ticker.lagSmoothing(0)
  return { /** Drops any scroll still in flight, so a new page opens where it should. */ settle: () => { lenis.stop(); lenis.start() }, destroy: () => { gsap.ticker.remove(raf); lenis.destroy() } }
}
export { gsap, ScrollTrigger, SplitText }
