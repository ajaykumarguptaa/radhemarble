/** Last resort, for whoever runs the server: gives an existing account a new password and signs it out everywhere. */
import { eq, sql } from 'drizzle-orm'
import { db, pool, schema } from '../db/client.ts'
import { destroyUserSessions, hashPassword } from '../modules/auth/auth.service.ts'
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters)')
const [u] = await db.update(schema.users).set({ passwordHash: await hashPassword(ADMIN_PASSWORD) }).where(eq(sql`lower(${schema.users.email})`, ADMIN_EMAIL.toLowerCase())).returning({ id: schema.users.id })
if (u) await destroyUserSessions(u.id)
console.log(u ? `New password set for ${ADMIN_EMAIL}` : `No account for ${ADMIN_EMAIL}`)
await pool.end()
