import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm'
import type { Permission } from '@showroom/shared'
import { db, schema, type Executor } from '../../db/client.ts'
import { badRequest, conflict, unauthorized } from '../../utils/errors.ts'

const { users, sessions, roles, rolePermissions } = schema
export const SESSION_DAYS = 14
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const newToken = () => randomBytes(32).toString('base64url')

const PARAMS = { N: 2 ** 16, r: 8, p: 2, maxmem: 256 * 1024 * 1024 }
const derive = (password: string, salt: Buffer, o: ScryptOptions) =>
  new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, o, (e, k) => (e ? no(e) : ok(k))))

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await derive(password, salt, PARAMS)
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('base64')}$${key.toString('base64')}`
}
export async function verifyPassword(password: string, stored: string) {
  const [, N, r, p, salt, key] = stored.split('$')
  if (!key) return false
  const expected = Buffer.from(key, 'base64')
  const actual = await derive(password, Buffer.from(salt!, 'base64'), { N: +N!, r: +r!, p: +p!, maxmem: PARAMS.maxmem })
  return timingSafeEqual(actual, expected)
}
// Verified against when the email is unknown, so timing does not reveal who has an account.
const decoy = hashPassword(newToken())

export type AuthUser = { id: string; email: string; name: string; phone: string | null; role: { key: string; name: string } | null; permissions: Permission[] }

export async function createSession(userId: string, userAgent?: string) {
  const token = newToken()
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, userAgent: userAgent?.slice(0, 300), expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) })
  return token
}
export async function getSessionUser(token: string): Promise<AuthUser | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name, phone: users.phone, roleId: users.roleId, roleKey: roles.key, roleName: roles.name })
    .from(sessions).innerJoin(users, eq(users.id, sessions.userId)).leftJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), eq(users.isActive, true)))
  if (!row) return null
  const perms = row.roleId
    ? (await db.select({ key: rolePermissions.permissionKey }).from(rolePermissions).where(eq(rolePermissions.roleId, row.roleId))).map((p) => p.key as Permission)
    : []
  return { id: row.id, email: row.email, name: row.name, phone: row.phone, role: row.roleKey ? { key: row.roleKey, name: row.roleName! } : null, permissions: perms }
}
export const destroySession = (token: string) => db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)))
export const destroyUserSessions = (userId: string, exceptToken?: string, ex: Executor = db) =>
  ex.delete(sessions).where(and(eq(sessions.userId, userId), exceptToken ? ne(sessions.tokenHash, sha256(exceptToken)) : undefined))

export async function register(input: { email: string; password: string; name: string; phone?: string }) {
  const passwordHash = await hashPassword(input.password)
  const [user] = await db.insert(users).values({ email: input.email.toLowerCase(), name: input.name, phone: input.phone, passwordHash })
    .onConflictDoNothing().returning({ id: users.id })
  if (!user) throw conflict('An account with this email already exists', 'email_taken')
  return user.id
}
export async function login(email: string, password: string) {
  const [user] = await db.select().from(users).where(eq(sql`lower(${users.email})`, email.toLowerCase()))
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoy))
  if (!user || !ok || !user.isActive) throw unauthorized('Incorrect email or password')
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id))
  return user.id
}
export async function changePassword(userId: string, current: string, next: string, token: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId))
  if (!user || !(await verifyPassword(current, user.passwordHash))) throw unauthorized('Current password is incorrect')
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId))
  await destroyUserSessions(userId, token)
}

const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // No letters or digits that look alike on paper.
const codeHash = (code: string) => sha256(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))
/** Shown once and kept only as a hash. Making a new one cancels the old one. */
export async function newRecoveryCode(userId: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId))
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw badRequest('Current password is incorrect')
  const code = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => CODE[randomInt(CODE.length)]).join('')).join('-')
  await db.update(users).set({ recoveryHash: codeHash(code), recoveryMadeAt: new Date() }).where(eq(users.id, userId))
  return code
}
/**
 * Super Admin only; other staff get a new password from a Super Admin.
 * The GSTIN is a second check, never the secret: it is printed on every bill. The code works once.
 */
export async function recover(i: { email: string; gstin: string; code: string; next: string }, shopGstin: string) {
  const wrong = badRequest('These details do not match. Check the email, GST number and recovery code.'), plain = (s: string) => s.toUpperCase().replace(/\s/g, '')
  const passwordHash = await hashPassword(i.next) // Before the checks, so timing says nothing about which one failed.
  if (!shopGstin || plain(i.gstin) !== plain(shopGstin)) throw wrong
  return db.transaction(async (tx) => {
    const [user] = await tx.update(users).set({ passwordHash, recoveryHash: null, recoveryMadeAt: null })
      .where(and(eq(sql`lower(${users.email})`, i.email), eq(users.recoveryHash, codeHash(i.code)), eq(users.isActive, true), sql`${users.roleId} = (select id from roles where key = 'super_admin')`)).returning({ id: users.id, email: users.email })
    if (!user) throw wrong
    await destroyUserSessions(user.id, undefined, tx)
    return user
  })
}
