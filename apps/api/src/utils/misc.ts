import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Executor } from '../db/client.ts'

/** Today's date in India, as YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const slugify = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export async function nextNumber(tx: Executor, prefix: string) {
  const { rows } = await tx.execute<{ n: string }>(sql`select nextval('document_number_seq') as n`)
  return `${prefix}-${new Date().getFullYear()}-${rows[0]!.n}`
}
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
  q: z.string().trim().max(100).optional(),
})
export type PageQuery = z.infer<typeof pageQuery>
export const paged = <T>(items: T[], total: number, q: { page: number; pageSize: number }) =>
  ({ items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) })
/** Escapes LIKE wildcards in user input. */
export const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`
export const uuidParam = z.object({ id: z.uuid() })
export const slugParam = z.object({ slug: z.string().min(1).max(200) })
export const moneyInput = z.coerce.number().min(0).max(999_999_999).transform((n) => n.toFixed(2))
export const qtyInput = z.coerce.number().positive().max(10_000_000).refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6, 'Use at most 3 decimals')
export const phoneInput = z.string().trim().regex(/^\+?[0-9][0-9 -]{8,16}$/, 'Enter a valid phone number')
