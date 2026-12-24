import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
/** Large decorative wordmarks. Loaded on their own, so they never hold up a page; their space is kept from the start. */
const Pressure = lazy(async () => { await import('@fontsource-variable/roboto-flex/wdth.css').catch(() => {}); return import('./reactbits/TextPressure') }), Tech = lazy(() => import('./reactbits/TechText'))
/** A decoration that fails to load leaves the plain name in its place. Nothing else on the page may notice. */
class Safe extends Component<{ plain: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.plain : <Suspense>{this.props.children}</Suspense> }
}
/** Letters swell under the pointer. When first seen a wave runs through them, slows and stops. The name spans the width, so its height follows from its length. */
export function PressureName({ name }: { name: string }) {
  const box = useRef<HTMLDivElement>(null), [speed, setSpeed] = useState(.6), n = Math.max(Array.from(name).length, 1)
  useEffect(() => {
    const timers: number[] = [], io = new IntersectionObserver(([x]) => { if (!x!.isIntersecting) return; io.disconnect(); for (const [ms, v] of [[2600, .4], [2900, .22], [3200, .1], [3500, 0]] as const) timers.push(window.setTimeout(() => setSpeed(v), ms)) }, { threshold: .5 })
    if (box.current) io.observe(box.current)
    return () => { io.disconnect(); timers.forEach(clearTimeout) }
  }, [])
  return <div ref={box} className="@container overflow-hidden"><div style={{ height: `max(24px, calc(155cqw / ${n}))` }}><Safe plain={<p className="text-center leading-none whitespace-nowrap uppercase" style={{ fontSize: `calc(130cqw / ${n})` }}>{name}</p>}><Pressure text={name} fit={1.55} italic={false} idle="wave" idleSpeed={speed} pressureColor="#C9876A" radius={.5} /></Safe></div></div>
}
/** Tiles fly in to lay the name, then it rests; each letter can be measured, dragged or tapped. */
export const TechName = ({ text }: { text: string }) => <div className="@container h-32 sm:h-52 lg:h-72"><Safe plain={<p className="grid h-full place-items-center font-display leading-none whitespace-nowrap" style={{ fontSize: `min(12.5rem, calc(160cqw / ${Math.max(Array.from(text).length, 1)}))` }}>{text}</p>}><Tech text={text} fontFamily="Marcellus" fontWeight={400} fontSize={200} letterSpacing={-.01} accentColor="#86503A" reveal="letter" dashLength={4} dashGap={2} specks={15} intro="assemble" introDuration={1.2} sweep={false} clickKick guides={false} /></Safe></div>
