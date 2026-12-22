import { eq } from 'drizzle-orm'
import { DEFAULT_ROLES, PERMISSIONS, SUPER_ADMIN } from '@showroom/shared'
import { hashPassword } from '../modules/auth/auth.service.ts'
import { db, schema } from './client.ts'
const { roles, permissions, rolePermissions, users } = schema

/** Idempotent. New permissions are added; roles that staff have edited are left alone. */
export async function bootstrapRoles() {
  for (const [key, description] of Object.entries(PERMISSIONS)) await db.insert(permissions).values({ key, description }).onConflictDoUpdate({ target: permissions.key, set: { description } })
  for (const [key, r] of Object.entries(DEFAULT_ROLES)) {
    const [created] = await db.insert(roles).values({ key, name: r.name, isSystem: true }).onConflictDoNothing().returning()
    const roleId = created?.id ?? (key === SUPER_ADMIN ? (await db.select().from(roles).where(eq(roles.key, key)))[0]!.id : null)
    if (roleId) await db.insert(rolePermissions).values(r.permissions.map((permissionKey) => ({ roleId, permissionKey }))).onConflictDoNothing()
  }
}
export async function createStaff(email: string, password: string, roleKey: string, name: string) {
  const [role] = await db.select().from(roles).where(eq(roles.key, roleKey))
  const [u] = await db.insert(users).values({ email: email.toLowerCase(), name, roleId: role!.id, passwordHash: await hashPassword(password) }).onConflictDoNothing().returning()
  return u ?? null
}
