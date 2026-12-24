/** The round WhatsApp button steps aside while something it would cover is on screen. It stays put if this never runs. */
import { useEffect, useSyncExternalStore, type RefObject } from 'react'
const onScreen = new Set<Element>(), listeners = new Set<() => void>()
const change = (el: Element, on: boolean) => { if (on === onScreen.has(el)) return; if (on) onScreen.add(el); else onScreen.delete(el); listeners.forEach((f) => f()) }
/** Mark an element the button must not cover. Pass `ready` when the element appears after loading. */
export function useHidesChat(ref: RefObject<Element | null>, ready: unknown = true) {
  useEffect(() => {
    const el = ref.current
    if (!el || !ready) return
    const io = new IntersectionObserver((seen) => change(el, seen.at(-1)!.isIntersecting)); io.observe(el)
    return () => { io.disconnect(); change(el, false) }
  }, [ref, ready])
}
export const useChatHidden = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => onScreen.size > 0, () => false)
