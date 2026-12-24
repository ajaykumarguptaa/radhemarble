/** Shapes that hold a page's place while it loads. They match the finished layout, so nothing jumps. */
import type { CSSProperties, ReactNode } from 'react'
export const Bone = ({ className = '', i = 0 }: { className?: string; i?: number }) => <span aria-hidden className={`bone block ${className}`} style={{ '--i': i } as CSSProperties} />
/** One spoken "Loading" for a whole group. */
export const Waiting = ({ className, children }: { className?: string; children: ReactNode }) => <div role="status" className={className}><span className="sr-only">Loading</span>{children}</div>
/** Goes straight inside a product grid. */
export const CardBones = ({ n = 8 }: { n?: number }) => <>{Array.from({ length: n }, (_, i) => <div key={i}><Bone i={i % 4} className="aspect-4/5 !rounded-lg" /><Bone i={i % 4} className="mt-3.5 h-5 w-4/5" /><Bone i={i % 4} className="mt-2 h-3.5 w-1/2" /><Bone i={i % 4} className="mt-2.5 h-4 w-2/5" /><Bone i={i % 4} className="mt-2.5 h-3.5 w-1/4" /></div>)}</>
/** The top of a listing: `crumb` keeps the row of the link back to all categories. */
export const ListingHeadBones = ({ crumb }: { crumb?: boolean }) => <Waiting>{crumb && <div className="flex min-h-11 items-center"><Bone className="h-4 w-20" /></div>}<Bone className="h-9 w-40 md:h-14" /><Bone i={1} className="mt-3 h-5 w-72 max-w-full md:h-7" /><Bone i={2} className="mt-1.5 h-5 w-44 md:hidden" /></Waiting>
