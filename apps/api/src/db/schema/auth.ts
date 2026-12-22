import { boolean, index, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { createdAt, id, ts, updatedAt } from './_helpers.ts'

export const roles = pgTable('roles', {
  id: id(), key: text().notNull().unique(), name: text().notNull(), isSystem: boolean().notNull().default(false),
  createdAt: createdAt(), updatedAt: updatedAt(),
})
export const permissions = pgTable('permissions', { key: text().primaryKey(), description: text().notNull() })
export const rolePermissions = pgTable('role_permissions', {
  roleId: uuid().notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionKey: text().notNull().references(() => permissions.key, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })])

export const users = pgTable('users', {
  id: id(), email: text().notNull(), passwordHash: text().notNull(), name: text().notNull(), phone: text(),
  /** Null for customers. Staff always have a role. */
  roleId: uuid().references(() => roles.id, { onDelete: 'restrict' }),
  /** SHA-256 of the one-time code a Super Admin keeps on paper for a lost password. */ recoveryHash: text(), recoveryMadeAt: ts(),
  isActive: boolean().notNull().default(true), lastLoginAt: ts(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`), index().on(t.roleId)])

/** Only the SHA-256 of the session token is stored, so a leaked table cannot be replayed. */
export const sessions = pgTable('sessions', {
  tokenHash: text().primaryKey(), userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: ts().notNull(), userAgent: text(), createdAt: createdAt(),
}, (t) => [index().on(t.userId), index().on(t.expiresAt)])

export const userAddresses = pgTable('user_addresses', {
  id: id(), userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
  label: text().notNull().default('Home'), name: text().notNull(), phone: text().notNull(),
  line1: text().notNull(), line2: text(), city: text().notNull(), state: text().notNull(), pincode: text().notNull(),
  isDefault: boolean().notNull().default(false), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.userId)])

export const customerNotes = pgTable('customer_notes', {
  id: id(), userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
  authorId: uuid().references(() => users.id, { onDelete: 'set null' }), body: text().notNull(), createdAt: createdAt(),
}, (t) => [index().on(t.userId)])

export const auditLogs = pgTable('audit_logs', {
  id: id(), actorId: uuid().references(() => users.id, { onDelete: 'set null' }), actorEmail: text(),
  action: text().notNull(), entity: text().notNull(), entityId: text(), detail: jsonb(), ip: text(), createdAt: createdAt(),
}, (t) => [index().on(t.createdAt), index().on(t.entity, t.entityId)])
