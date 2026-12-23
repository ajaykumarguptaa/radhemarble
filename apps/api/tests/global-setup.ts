import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { workerUrl, WORKERS } from './db-url.ts'
export default async function setup() {
  await Promise.all(Array.from({ length: WORKERS }, async (_, i) => {
    const url = new URL(workerUrl(i + 1)), name = url.pathname.slice(1)
    const root = new URL(url); root.pathname = '/postgres'
    const c = new pg.Client({ connectionString: root.toString() }); await c.connect()
    if (!(await c.query('select 1 from pg_database where datname = $1', [name])).rowCount) await c.query(`create database "${name}"`)
    await c.end()
    const pool = new pg.Pool({ connectionString: url.toString() }); await migrate(drizzle(pool), { migrationsFolder: 'drizzle' }); await pool.end()
  }))
}
