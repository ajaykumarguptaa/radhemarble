import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { db, pool } from './client.ts'

await migrate(db, { migrationsFolder: process.env.MIGRATIONS_DIR ?? 'drizzle' })
await pool.end()
console.log('Migrations applied')
