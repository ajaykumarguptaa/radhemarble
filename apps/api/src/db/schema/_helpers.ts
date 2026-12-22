import { numeric, timestamp, uuid } from 'drizzle-orm/pg-core'
export const id = () => uuid().primaryKey().defaultRandom()
export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()
export const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
export const ts = () => timestamp({ withTimezone: true })
/** Money stays a string end to end so it never passes through a float column. */
export const money = () => numeric({ precision: 14, scale: 2 })
export const qty = () => numeric({ precision: 14, scale: 3, mode: 'number' })
export const percent = () => numeric({ precision: 5, scale: 2, mode: 'number' })
