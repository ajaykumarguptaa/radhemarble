/** The opening in index.html: veins run through a slab of black marble, the mark is laid on it, then the slab parts along its main vein. */
const root = document.documentElement, LAID = 1900, LONGEST = 6000
/** Resolves when the page may be drawn: the route is in, and in the full opening the mark has been laid. A slow phone has used that time up already. */
export async function splashReady(routed: Promise<unknown>) {
  if (!root.dataset.splash) return
  const wait = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms - performance.now())))
  await Promise.all([Promise.race([routed, wait(performance.now() + LONGEST)]), root.dataset.splash === 'full' && wait(LAID)])
}
export function openSplash() {
  const gone = () => { document.getElementById('splash')?.remove(); delete root.dataset.splash }
  if (root.dataset.splash !== 'full') return gone()
  root.dataset.splash = 'open'; setTimeout(gone, 1350)
}
