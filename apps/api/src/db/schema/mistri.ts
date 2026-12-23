import { boolean, index, pgTable, text } from 'drizzle-orm/pg-core'
import { TRADES, type Trade } from '@showroom/shared'
import { createdAt, id, updatedAt } from './_helpers.ts'

/** Mistris the shop knows. Staff only: never sent to the public website. */
export const mistris = pgTable('mistris', {
  id: id(), name: text().notNull(), phone: text().notNull(), /** Last 10 digits, so one person is saved once. */ phoneKey: text().notNull().unique(), otherPhone: text(),
  trade: text({ enum: Object.keys(TRADES) as [Trade, ...Trade[]] }).notNull(), area: text(), rate: text(), notes: text(), isActive: boolean().notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index().on(t.trade)])
