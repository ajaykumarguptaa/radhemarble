import { lazy, Suspense } from 'react'
/** Large decorative wordmarks. Loaded on their own, so they never hold up a page; their space is kept from the start. */
const Pressure = lazy(async () => { await import('@fontsource-variable/roboto-flex/wdth.css'); return import('./reactbits/TextPressure') }), Tech = lazy(() => import('./reactbits/TechText'))
/** Letters swell under the pointer, and a slow wave runs through them otherwise. The name spans the width, so its height follows from its length. */
export const PressureName = ({ name }: { name: string }) => <div className="@container overflow-hidden"><div style={{ height: `max(24px, calc(155cqw / ${Math.max(Array.from(name).length, 1)}))` }}><Suspense><Pressure text={name} fit={1.55} italic={false} idle="wave" idleSpeed={.6} pressureColor="#C9876A" radius={.5} /></Suspense></div></div>
/** Tiles fly in to lay the name; each letter can then be measured, dragged or tapped. */
export const TechName = ({ text }: { text: string }) => <div className="h-52 sm:h-72 lg:h-[26rem]"><Suspense><Tech text={text} fontFamily="Marcellus" fontWeight={400} fontSize={200} letterSpacing={-.01} accentColor="#86503A" reveal="letter" dashLength={4} dashGap={2} specks={15} intro="assemble" introDuration={2} clickKick guides={false} /></Suspense></div>
