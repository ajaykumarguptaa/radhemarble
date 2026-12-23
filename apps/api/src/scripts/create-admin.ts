import { bootstrapRoles, createStaff } from '../db/bootstrap.ts'
import { pool } from '../db/client.ts'
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters)')
await bootstrapRoles()
console.log((await createStaff(ADMIN_EMAIL, ADMIN_PASSWORD, 'super_admin', 'Super Admin')) ? `Created ${ADMIN_EMAIL}` : `${ADMIN_EMAIL} already exists; nothing changed`)
await pool.end()
