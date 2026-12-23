import { Router } from 'express'
import { and, eq, getTableColumns, getTableName, ilike, inArray, or, type SQL } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import type { Permission } from '@showroom/shared'
import { db, schema } from '../db/client.ts'
import { can } from '../middleware/auth.ts'
import { audit } from './audit.ts'
import { notFound } from './errors.ts'
import { like, pageQuery, paged, uuidParam } from './misc.ts'

type Opts = { table: PgTable; input: z.ZodObject; view: Permission[]; manage: Permission; search: string[]; orderBy: string[]; /** Columns the list can be narrowed by, as ?column=value. */ filter?: string[]; image?: string; prepare?: (v: Record<string, unknown>, id?: string) => Promise<Record<string, unknown>> | Record<string, unknown> }
/** List, create, update and delete for simple admin tables, with permission checks and audit entries. */
export function crudRouter(o: Opts) {
  const r = Router(), name = getTableName(o.table)
  const cols = getTableColumns(o.table) as Record<string, AnyPgColumn>
  const { mediaAssets } = schema
  r.get('/', can(...o.view), async (req, res) => {
    const q = pageQuery.parse(req.query)
    const where: SQL | undefined = and(q.q ? or(...o.search.map((c) => ilike(cols[c]!, like(q.q!)))) : undefined, ...(o.filter ?? []).flatMap((c) => { const v = req.query[c]; return typeof v === 'string' && v ? [eq(cols[c]!, v)] : [] }))
    const [rows, total] = await Promise.all([db.select().from(o.table).where(where).orderBy(...o.orderBy.map((c) => cols[c]!)).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.$count(o.table, where)])
    const ids = o.image ? rows.flatMap((x) => (x[o.image!] ? [x[o.image!] as string] : [])) : []
    const imgs = ids.length ? await db.select({ id: mediaAssets.id, url: mediaAssets.secureUrl }).from(mediaAssets).where(inArray(mediaAssets.id, ids)) : []
    res.json(paged(rows.map((x) => ({ ...x, imageUrl: o.image ? (imgs.find((m) => m.id === x[o.image!])?.url ?? null) : undefined })), total, q))
  })
  r.post('/', can(o.manage), async (req, res) => {
    const input = o.input.parse(req.body) as Record<string, unknown>
    const values = o.prepare ? await o.prepare(input) : input
    const [row] = (await db.insert(o.table).values(values as never).returning()) as { id: string }[]
    await audit(req, 'create', name, row!.id, values); res.status(201).json(row)
  })
  r.patch('/:id', can(o.manage), async (req, res) => {
    const { id } = uuidParam.parse(req.params)
    // Parse the full shape: a partial Zod parse would silently re-apply defaults.
    const [old] = await db.select().from(o.table).where(eq(cols.id!, id))
    if (!old) throw notFound()
    const input = o.input.parse({ ...old, ...req.body }) as Record<string, unknown>
    const values = o.prepare ? await o.prepare(input, id) : input
    const [row] = await db.update(o.table).set(values as never).where(and(eq(cols.id!, id))).returning()
    await audit(req, 'update', name, id, req.body); res.json(row)
  })
  r.delete('/:id', can(o.manage), async (req, res) => {
    const { id } = uuidParam.parse(req.params)
    const gone = await db.delete(o.table).where(eq(cols.id!, id)).returning()
    if (!gone.length) throw notFound()
    await audit(req, 'delete', name, id, gone[0]); res.status(204).end()
  })
  return r
}
