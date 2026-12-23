import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { env } from '../config/env.ts'
import { logger } from '../utils/logger.ts'
import * as schema from './schema/index.ts'

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 15 })
// A hosted database closes idle connections when it sleeps. The pool replaces them; without a listener the process would exit.
pool.on('error', (err) => logger.warn({ err }, 'Idle database connection closed'))
export const db = drizzle(pool, { schema, casing: 'snake_case' })
export type Db = NodePgDatabase<typeof schema>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/** Repositories accept either, so any of them can join a transaction. */
export type Executor = Db | Tx
export { schema }
