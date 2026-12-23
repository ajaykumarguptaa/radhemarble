/** Bakaya: what each customer owes across all their bills, and collecting it. */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { fromPaise, phoneKey, toPaise, waNumber, type DueLanguage, type Followup, type PaidBy } from '@showroom/shared'
import { db, schema, type Executor, type Tx } from '../../db/client.ts'
import { badRequest, conflict, notFound } from '../../utils/errors.ts'
import { like, nextNumber, paged, today, type PageQuery } from '../../utils/misc.ts'
import { getSettings } from '../settings/settings.service.ts'

const { customerAccounts: accounts, sales, oldDues, dueReceipts, dueFollowups, salePayments, users } = schema
export const SALE_DUE = sql.raw(`((case when sales.status = 'cancelled' then 0 else sales.total - sales.returned_total end) - sales.paid_total - sales.written_off)::numeric(16,2)`)
const OLD_DUE = sql.raw(`((case when old_dues.is_cancelled then 0 else old_dues.amount end) - old_dues.paid_total - old_dues.written_off)::numeric(16,2)`)
/** Net owed by each customer. A refund we owe them lowers it. */
export const ACCOUNT_NET = sql`(select account_id, sum(due) as net from (select account_id, ${SALE_DUE} as due from sales union all select account_id, ${OLD_DUE} from old_dues) d where due <> 0 group by account_id)`

type Doc = { id: string; kind: 'bill' | 'old'; accountId: string; number: string; day: string; dueOn: string; total: string; due: string; note: string | null }
/** Every bill and old balance that is not settled, oldest payment date first. */
async function openDocs(ex: Executor, creditDays: number, accountId?: string) {
  const only = accountId ? sql`and account_id = ${accountId}` : sql``
  return (await ex.execute<Doc>(sql`select id, kind, account_id as "accountId", number, to_char(day, 'YYYY-MM-DD') as day, to_char(due_on, 'YYYY-MM-DD') as "dueOn", total, due, note from (
    select id, 'bill' as kind, account_id, number, sold_on as day, coalesce(due_on, sold_on + ${creditDays}::int) as due_on, (total - returned_total)::numeric(16,2) as total, ${SALE_DUE} as due, null as note, created_at from sales where ${SALE_DUE} <> 0 ${only}
    union all select id, 'old', account_id, number, day, coalesce(due_on, day), amount, ${OLD_DUE}, note, created_at from old_dues where ${OLD_DUE} <> 0 ${only}) d order by due_on, day, created_at, id`)).rows
}
const daysLate = (dueOn: string) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(dueOn)) / 86_400_000))
/** What one customer owes. Money we owe them is set against their oldest bills first. */
function summarise(docs: Doc[]) {
  let credit = docs.reduce((a, d) => a - Math.min(0, toPaise(d.due)), 0)
  const open = docs.filter((d) => toPaise(d.due) > 0).map((d) => { const due = toPaise(d.due), used = Math.min(due, credit); credit -= used; return { ...d, due: due - used, late: daysLate(d.dueOn) } }).filter((d) => d.due > 0)
  const due = open.reduce((a, d) => a + d.due, 0) - credit, late = open.filter((d) => d.late > 0)
  return { due, overdue: late.reduce((a, d) => a + d.due, 0), days: Math.max(0, ...late.map((d) => d.late)), open }
}
const shown = (open: ReturnType<typeof summarise>['open']) => open.map(({ accountId: _, ...d }) => ({ ...d, due: fromPaise(d.due) }))

export type Person = { name: string; phone?: string | null; address?: string | null }
/** The customer's account, made on their first bill. A deleted one comes back when they buy again. */
export async function accountFor(tx: Tx, p: Person) {
  const key = phoneKey(p.phone)
  if (key) {
    const [a] = await tx.insert(accounts).values({ name: p.name, phone: p.phone, phoneKey: key, address: p.address }).onConflictDoUpdate({ target: accounts.phoneKey, set: { address: sql`coalesce(${accounts.address}, excluded.address)`, deletedAt: null, updatedAt: new Date() } }).returning({ id: accounts.id })
    return a!.id
  }
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`account:${p.name.toLowerCase()}`}, 0))`)
  const [a] = await tx.select({ id: accounts.id }).from(accounts).where(and(isNull(accounts.phoneKey), sql`lower(${accounts.name}) = lower(${p.name})`)).orderBy(asc(accounts.createdAt)).limit(1)
  if (a) await tx.update(accounts).set({ deletedAt: null }).where(eq(accounts.id, a.id))
  return a?.id ?? (await tx.insert(accounts).values({ name: p.name, address: p.address }).returning({ id: accounts.id }))[0]!.id
}
/** Everything that changes what a customer owes locks the account first, then its bills. */
const lockAccount = async (tx: Tx, id: string) => {
  const [a] = await tx.select().from(accounts).where(eq(accounts.id, id)).for('update')
  if (!a) throw notFound('Customer')
  return a
}
const lockDocs = async (tx: Tx, id: string) => {
  await tx.select({ id: sales.id }).from(sales).where(eq(sales.accountId, id)).orderBy(sales.id).for('update')
  await tx.select({ id: oldDues.id }).from(oldDues).where(eq(oldDues.accountId, id)).orderBy(oldDues.id).for('update')
}
type Entry = { kind: 'payment' | 'refund' | 'waiver' | 'reversal' | 'waiver_back'; paise: number; method: PaidBy | 'adjusted'; reference?: string | null; receiptId?: string | null; actorId: string }
/** Writes one line of the payment history and moves the matching total with it. */
export async function postEntry(tx: Tx, doc: { id: string; kind: 'bill' | 'old' }, e: Entry) {
  await tx.insert(salePayments).values({ [doc.kind === 'bill' ? 'saleId' : 'oldDueId']: doc.id, kind: e.kind, amount: fromPaise(e.paise), method: e.method, reference: e.reference, receiptId: e.receiptId, createdBy: e.actorId })
  const t = doc.kind === 'bill' ? sales : oldDues, by = fromPaise(e.kind === 'payment' || e.kind === 'waiver' ? e.paise : -e.paise)
  await tx.update(t).set(e.kind === 'waiver' || e.kind === 'waiver_back' ? { writtenOff: sql`${t.writtenOff} + ${by}::numeric` } : { paidTotal: sql`${t.paidTotal} + ${by}::numeric` }).where(eq(t.id, doc.id))
}
/** Uses a refund we owe on one bill to settle the customer's other bills. No cash moves. */
async function offset(tx: Tx, docs: Doc[], actorId: string) {
  const left = docs.map((d) => ({ ...d, paise: toPaise(d.due) }))
  for (const from of left.filter((d) => d.paise < 0)) for (const to of left.filter((d) => d.paise > 0)) {
    const paise = Math.min(-from.paise, to.paise); if (paise <= 0) continue
    await postEntry(tx, from, { kind: 'refund', paise, method: 'adjusted', reference: to.number, actorId }); await postEntry(tx, to, { kind: 'payment', paise, method: 'adjusted', reference: from.number, actorId })
    from.paise += paise; to.paise -= paise
  }
  return left.filter((d) => d.paise > 0)
}
export type Collect = { idempotencyKey: string; amount: string; waived?: string; method: PaidBy; reference?: string | null; note?: string | null; receivedOn: string; /** Pay this bill only. */ saleId?: string }
/** Records money that already changed hands, oldest bill first. It moves no money. */
export async function collect(accountId: string, i: Collect, actorId: string) {
  if (i.receivedOn > today()) throw badRequest('The payment date cannot be in the future')
  const { dues } = await getSettings()
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId)
    const [repeat] = await tx.select().from(dueReceipts).where(eq(dueReceipts.idempotencyKey, i.idempotencyKey))
    if (repeat) { if (repeat.accountId !== accountId) throw conflict('This payment was already recorded'); return { id: repeat.id, number: repeat.number, amount: repeat.amount, balance: fromPaise(summarise(await openDocs(tx, dues.creditDays, accountId)).due) } }
    await lockDocs(tx, accountId)
    const all = await openDocs(tx, dues.creditDays, accountId), amount = toPaise(i.amount), waived = toPaise(i.waived ?? 0)
    const docs = i.saleId ? all.filter((d) => d.id === i.saleId).map((d) => ({ ...d, paise: toPaise(d.due) })).filter((d) => d.paise > 0) : await offset(tx, all, actorId)
    const owed = docs.reduce((a, d) => a + d.paise, 0)
    if (!owed) throw conflict(i.saleId ? 'Nothing is due on this sale' : 'This customer owes nothing')
    if (amount + waived <= 0) throw badRequest('Enter an amount')
    if (amount + waived > owed) throw badRequest(`Only ${fromPaise(owed)} is due`)
    const [r] = await tx.insert(dueReceipts).values({ number: await nextNumber(tx, 'RCP'), accountId, amount: fromPaise(amount), waived: fromPaise(waived), method: i.method, reference: i.reference, note: i.note, receivedOn: i.receivedOn, idempotencyKey: i.idempotencyKey, createdBy: actorId }).returning()
    for (const [kind, total] of [['payment', amount], ['waiver', waived]] as const) {
      let left = total
      for (const d of docs) {
        const paise = Math.min(left, d.paise); if (paise <= 0) continue
        await postEntry(tx, d, { kind, paise, method: kind === 'payment' ? i.method : 'adjusted', reference: i.reference, receiptId: r!.id, actorId }); d.paise -= paise; left -= paise
      }
    }
    const { due } = summarise(await openDocs(tx, dues.creditDays, accountId))
    if (due <= 0) await tx.update(accounts).set({ promisedOn: null }).where(eq(accounts.id, accountId))
    return { id: r!.id, number: r!.number, amount: r!.amount, balance: fromPaise(due) }
  })
}
/** For a bounced cheque or a wrong entry. The receipt stays on record and the bills are owed again. */
export async function voidReceipt(id: string, reason: string, actorId: string) {
  const [found] = await db.select({ accountId: dueReceipts.accountId }).from(dueReceipts).where(eq(dueReceipts.id, id))
  if (!found) throw notFound('Receipt')
  return db.transaction(async (tx) => {
    await lockAccount(tx, found.accountId); await lockDocs(tx, found.accountId)
    const [r] = await tx.select().from(dueReceipts).where(eq(dueReceipts.id, id)).for('update')
    if (r!.voidedAt) throw conflict('This receipt is already cancelled')
    for (const p of await tx.select().from(salePayments).where(eq(salePayments.receiptId, id))) {
      const bill = !!p.saleId, docId = (p.saleId ?? p.oldDueId)!, t = bill ? sales : oldDues
      const [d] = await tx.select({ paid: t.paidTotal, off: t.writtenOff }).from(t).where(eq(t.id, docId)), doc = { id: docId, kind: bill ? 'bill' : 'old' } as const
      if (p.kind === 'payment') {
        if (toPaise(d!.paid) < toPaise(p.amount)) throw conflict('Part of this payment was already refunded, so it cannot be cancelled')
        await postEntry(tx, doc, { kind: 'reversal', paise: toPaise(p.amount), method: p.method, reference: r!.number, receiptId: id, actorId })
      } else {
        const paise = Math.min(toPaise(d!.off), toPaise(p.amount)) // Returned goods may already have used some of it up.
        if (paise > 0) await postEntry(tx, doc, { kind: 'waiver_back', paise, method: 'adjusted', reference: r!.number, receiptId: id, actorId })
      }
    }
    await tx.update(accounts).set({ deletedAt: null }).where(eq(accounts.id, r!.accountId)) // They owe again.
    await tx.update(dueReceipts).set({ voidedAt: new Date(), voidReason: reason }).where(eq(dueReceipts.id, id))
    return r!
  })
}
/** After goods come back, a waiver larger than what is left would look like money we owe. */
export async function trimWaiver(tx: Tx, saleId: string, actorId: string) {
  const [s] = await tx.select().from(sales).where(eq(sales.id, saleId)), off = toPaise(s!.writtenOff), net = s!.status === 'cancelled' ? 0 : toPaise(s!.total) - toPaise(s!.returnedTotal)
  const extra = off - Math.max(0, Math.min(off, net - toPaise(s!.paidTotal)))
  if (extra > 0) await postEntry(tx, { id: saleId, kind: 'bill' }, { kind: 'waiver_back', paise: extra, method: 'adjusted', reference: 'Goods returned', actorId })
}

export const DUE_VIEWS = ['overdue', 'remind', 'promised', 'settled', 'deleted'] as const
export async function listDues(q: PageQuery & { show?: (typeof DUE_VIEWS)[number]; order?: 'oldest' | 'name' }) {
  const s = await getSettings(), now = today(), { creditDays, remindEvery } = s.dues, search = q.q ? sql`concat_ws(' ', a.name, a.phone, a.phone_key) ilike ${like(q.q)}` : sql`true`
  const setup = { ...s.dues, shop: s.business.name }
  type Row = { id: string; name: string; phone: string | null; language: DueLanguage | null; remindersOff: boolean; promisedOn: string | null; remindedAt: string | null }
  const cols = sql`a.id, a.name, a.phone, a.language, a.reminders_off as "remindersOff", to_char(a.promised_on, 'YYYY-MM-DD') as "promisedOn", (select max(f.created_at) from due_followups f where f.account_id = a.id and f.kind = 'whatsapp') as "remindedAt"`
  const [docs, got] = await Promise.all([openDocs(db, creditDays), db.execute<{ today: string; month: string }>(sql`select coalesce(sum(amount) filter (where received_on = ${now}::date), 0)::numeric(16,2) as today, coalesce(sum(amount), 0)::numeric(16,2) as month from due_receipts where voided_at is null and received_on between date_trunc('month', ${now}::date) and ${now}::date`)])
  const by = new Map<string, Doc[]>(); for (const d of docs) by.set(d.accountId, [...(by.get(d.accountId) ?? []), d])
  const sums = new Map([...by].map(([id, d]) => [id, summarise(d)] as const).filter(([, x]) => x.due > 0))
  const age = [0, 0, 0, 0]; for (const x of sums.values()) for (const d of x.open) age[d.late === 0 ? 0 : d.late <= 30 ? 1 : d.late <= 90 ? 2 : 3]! += d.due
  const total = (f: 'due' | 'overdue') => fromPaise([...sums.values()].reduce((a, x) => a + x[f], 0))
  const totals = { due: total('due'), overdue: total('overdue'), customers: sums.size, age: age.map(fromPaise), collectedToday: got.rows[0]!.today, collectedMonth: got.rows[0]!.month }
  const ids = [...sums.keys()], within = ids.length ? sql`a.id in (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`false`
  if (q.show === 'settled' || q.show === 'deleted') {
    // Anyone who owes money stays in the main list, so nothing can hide a debt.
    const where = sql`not (${within}) and a.deleted_at is ${q.show === 'deleted' ? sql`not null` : sql`null`} and ${search}`
    const [rows, n] = await Promise.all([db.execute<Row & { received: string; lastPaid: string | null }>(sql`select ${cols}, coalesce(p.received, 0)::numeric(16,2) as received, to_char(p.last_paid, 'YYYY-MM-DD') as "lastPaid" from customer_accounts a left join lateral (
      select sum(case when p.kind = 'payment' then p.amount when p.kind in ('refund', 'reversal') then -p.amount else 0 end) as received, max(coalesce(r.received_on, (p.created_at at time zone 'Asia/Kolkata')::date)) filter (where p.kind = 'payment' and r.voided_at is null) as last_paid
      from sale_payments p left join sales s on s.id = p.sale_id left join old_dues o on o.id = p.old_due_id left join due_receipts r on r.id = p.receipt_id where coalesce(s.account_id, o.account_id) = a.id and p.method <> 'adjusted') p on true
      where ${where} order by p.last_paid desc nulls last, a.name, a.id limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`), db.execute<{ n: number }>(sql`select count(*)::int as n from customer_accounts a where ${where}`)])
    return { ...paged(rows.rows.map((r) => ({ ...r, due: '0.00', overdue: '0.00', days: 0, open: [] as ReturnType<typeof shown> })), n.rows[0]!.n, q), totals, setup }
  }
  const since = Date.now() - remindEvery * 86_400_000
  const rows = (await db.execute<Row>(sql`select ${cols} from customer_accounts a where ${within} and ${search}`)).rows.map((r) => ({ ...r, ...sums.get(r.id)! })).filter((r) =>
    q.show === 'overdue' ? r.overdue > 0 : q.show === 'promised' ? !!r.promisedOn && r.promisedOn <= now
      : q.show === 'remind' ? r.overdue > 0 && !r.remindersOff && !!waNumber(r.phone) && !(r.promisedOn && r.promisedOn >= now) && !(r.remindedAt && Date.parse(r.remindedAt) > since) : true)
  rows.sort((a, b) => (q.order === 'name' ? a.name.localeCompare(b.name) : q.order === 'oldest' ? b.days - a.days || b.due - a.due : b.due - a.due) || a.id.localeCompare(b.id))
  const at = (q.page - 1) * q.pageSize
  return { ...paged(rows.slice(at, at + q.pageSize).map((r) => ({ ...r, due: fromPaise(r.due), overdue: fromPaise(r.overdue), open: shown(r.open) })), rows.length, q), totals, setup }
}
type Line = { day: string; at: string; what: string; number: string; saleId: string | null; debit: string; credit: string }
/** Bills on one side, money received and goods returned on the other. Moves between the customer's own bills cancel out, so they are left out. */
export const statementOf = async (id: string) => (await db.execute<Line>(sql`select to_char(day, 'YYYY-MM-DD') as day, at, what, number, sale_id as "saleId", debit::numeric(16,2) as debit, credit::numeric(16,2) as credit from (
  select sold_on as day, created_at as at, 'bill' as what, number, id as sale_id, total as debit, 0 as credit from sales where account_id = ${id}
  union all select (updated_at at time zone 'Asia/Kolkata')::date, updated_at, 'cancelled', number, id, 0, total from sales where account_id = ${id} and status = 'cancelled'
  union all select day, created_at, 'old', number, null, amount, 0 from old_dues where account_id = ${id} and not is_cancelled
  union all select (r.created_at at time zone 'Asia/Kolkata')::date, r.created_at, 'returned', r.number, s.id, 0, r.amount from sale_returns r join sales s on s.id = r.sale_id where s.account_id = ${id}
  union all select coalesce(case when p.kind in ('payment', 'waiver') then r.received_on end, (min(p.created_at) at time zone 'Asia/Kolkata')::date), min(p.created_at), p.kind, coalesce(r.number, min(s.number)), case when r.id is null then min(s.id::text)::uuid end,
      sum(case when p.kind in ('refund', 'reversal', 'waiver_back') then p.amount else 0 end), sum(case when p.kind in ('payment', 'waiver') then p.amount else 0 end)
    from sale_payments p left join sales s on s.id = p.sale_id left join old_dues o on o.id = p.old_due_id left join due_receipts r on r.id = p.receipt_id
    where coalesce(s.account_id, o.account_id) = ${id} and not (p.method = 'adjusted' and p.kind in ('payment', 'refund')) group by p.kind, r.id, coalesce(r.id, p.id)) t order by day, at, debit desc`)).rows
export async function getAccount(id: string) {
  const s = await getSettings(), [a] = await db.select().from(accounts).where(eq(accounts.id, id))
  if (!a) throw notFound('Customer')
  const [docs, lines, receipts, followups, old] = await Promise.all([openDocs(db, s.dues.creditDays, id), statementOf(id),
    db.select({ r: dueReceipts, by: users.name }).from(dueReceipts).leftJoin(users, eq(users.id, dueReceipts.createdBy)).where(eq(dueReceipts.accountId, id)).orderBy(desc(dueReceipts.createdAt)).limit(1000),
    db.select({ f: dueFollowups, by: users.name }).from(dueFollowups).leftJoin(users, eq(users.id, dueFollowups.createdBy)).where(eq(dueFollowups.accountId, id)).orderBy(desc(dueFollowups.createdAt)).limit(100),
    db.select({ id: oldDues.id }).from(oldDues).where(and(eq(oldDues.accountId, id), eq(oldDues.isCancelled, false), sql`${oldDues.paidTotal} + ${oldDues.writtenOff} = 0`))])
  const x = summarise(docs); let run = 0
  const { phoneKey: _, ...account } = a
  return { ...account, due: fromPaise(x.due), overdue: fromPaise(x.overdue), days: x.days, open: shown(x.open).map((d) => ({ ...d, removable: old.some((o) => o.id === d.id) })), setup: { ...s.dues, shop: s.business.name },
    lines: lines.map((l) => ({ ...l, balance: fromPaise((run += toPaise(l.debit) - toPaise(l.credit))) })), receipts: receipts.map(({ r: { idempotencyKey: _k, ...r }, by }) => ({ ...r, by })), followups: followups.map(({ f, by }) => ({ ...f, by })) }
}
export async function getReceipt(id: string) {
  const [x] = await db.select({ r: dueReceipts, a: accounts }).from(dueReceipts).innerJoin(accounts, eq(accounts.id, dueReceipts.accountId)).where(eq(dueReceipts.id, id))
  if (!x) throw notFound('Receipt')
  const spread = (await db.execute<{ number: string; amount: string; kind: string }>(sql`select coalesce(s.number, 'Earlier balance') as number, p.amount, p.kind from sale_payments p left join sales s on s.id = p.sale_id where p.receipt_id = ${id} and p.kind in ('payment', 'waiver') order by p.created_at, p.id`)).rows
  return { ...x.r, account: x.a, spread, balance: fromPaise(Math.max(0, summarise(await openDocs(db, 0, x.a.id)).due)) }
}
export type OldDue = { amount: string; day: string; dueOn?: string | null; note?: string | null }
const insertOld = async (tx: Tx, accountId: string, i: OldDue, actorId: string) => {
  if (i.day > today()) throw badRequest('The date cannot be in the future')
  if (toPaise(i.amount) <= 0) throw badRequest('Enter an amount')
  return (await tx.insert(oldDues).values({ ...i, number: await nextNumber(tx, 'OLD'), accountId, createdBy: actorId }).returning({ id: oldDues.id }))[0]!.id
}
/** Brings a balance from the paper khata into the system. */
export const addPerson = (p: Person, i: OldDue, actorId: string) => db.transaction(async (tx) => { const id = await accountFor(tx, p); await insertOld(tx, id, i, actorId); return { id } })
export const addOldDue = (id: string, i: OldDue, actorId: string) => db.transaction(async (tx) => { await lockAccount(tx, id); await tx.update(accounts).set({ deletedAt: null }).where(eq(accounts.id, id)); return { id: await insertOld(tx, id, i, actorId) } })
export async function cancelOldDue(id: string) {
  const [o] = await db.update(oldDues).set({ isCancelled: true }).where(and(eq(oldDues.id, id), eq(oldDues.isCancelled, false), sql`${oldDues.paidTotal} + ${oldDues.writtenOff} = 0`)).returning()
  if (!o) throw conflict('Money was already received against this balance. Cancel that receipt first.')
  return o
}
/** Takes a khata that is fully settled off the lists. Its bills, receipts and notes are kept, and it can be restored. */
export const deleteAccount = (id: string) => db.transaction(async (tx) => {
  const a = await lockAccount(tx, id); await lockDocs(tx, id)
  if (a.deletedAt) throw conflict('This khata is already deleted')
  const { due } = summarise(await openDocs(tx, 0, id))
  if (due) throw conflict(due > 0 ? `${a.name} still owes ${fromPaise(due)}. Collect it or write it off first.` : `You still owe ${a.name} ${fromPaise(-due)}. Settle it first.`, 'not_settled')
  await tx.update(accounts).set({ deletedAt: new Date(), promisedOn: null }).where(eq(accounts.id, id))
  return { name: a.name, phone: a.phone }
})
export async function restoreAccount(id: string) {
  const [a] = await db.update(accounts).set({ deletedAt: null }).where(eq(accounts.id, id)).returning()
  if (!a) throw notFound('Customer')
  return { name: a.name }
}
export type AccountPatch = Partial<{ name: string; phone: string | null; address: string | null; note: string | null; language: DueLanguage | null; remindersOff: boolean }>
/** Saving a number that already has an account joins the two, but only after staff say so. */
export async function updateAccount(id: string, i: AccountPatch, join: boolean) {
  return db.transaction(async (tx) => {
    const key = i.phone === undefined ? undefined : phoneKey(i.phone)
    const [other] = key ? await tx.select().from(accounts).where(and(eq(accounts.phoneKey, key), sql`${accounts.id} <> ${id}`)) : []
    if (other && !join) throw conflict(`${other.name} already has a khata with this number`, 'account_exists')
    // Always in the same order, so two joins at once cannot block each other.
    for (const x of [id, ...(other ? [other.id] : [])].sort()) await lockAccount(tx, x)
    if (other) {
      await tx.update(sales).set({ accountId: other.id, updatedAt: sql`${sales.updatedAt}` }).where(eq(sales.accountId, id)); await tx.update(oldDues).set({ accountId: other.id }).where(eq(oldDues.accountId, id))
      await tx.update(dueReceipts).set({ accountId: other.id }).where(eq(dueReceipts.accountId, id)); await tx.update(dueFollowups).set({ accountId: other.id }).where(eq(dueFollowups.accountId, id))
      await tx.delete(accounts).where(eq(accounts.id, id))
    }
    const to = other?.id ?? id
    await tx.update(accounts).set({ ...i, ...(key !== undefined && { phoneKey: key }), ...(other && { deletedAt: null }) }).where(eq(accounts.id, to))
    return { id: to, joined: !!other }
  })
}
export async function addFollowup(id: string, i: { kind: Followup; note?: string | null; promisedOn?: string | null }, actorId: string) {
  if (i.promisedOn && i.promisedOn < today()) throw badRequest('Choose today or a later day')
  const { dues } = await getSettings()
  await db.transaction(async (tx) => {
    await lockAccount(tx, id)
    await tx.insert(dueFollowups).values({ ...i, accountId: id, due: fromPaise(summarise(await openDocs(tx, dues.creditDays, id)).due), createdBy: actorId })
    if (i.promisedOn) await tx.update(accounts).set({ promisedOn: i.promisedOn }).where(eq(accounts.id, id))
  })
}
/** What past customers still owe, for the sale form. */
export async function owedBy(ids: string[]) {
  if (!ids.length) return new Map<string, string>()
  const { dues } = await getSettings(), rows = await Promise.all(ids.map(async (id) => [id, summarise(await openDocs(db, dues.creditDays, id)).due] as const))
  return new Map(rows.filter(([, d]) => d > 0).map(([id, d]) => [id, fromPaise(d)]))
}
/** Everyone's balance today, as a spreadsheet. */
export async function duesReport() {
  const { dues } = await getSettings(), docs = await openDocs(db, dues.creditDays), by = new Map<string, Doc[]>(); for (const d of docs) by.set(d.accountId, [...(by.get(d.accountId) ?? []), d])
  const people = by.size ? await db.select().from(accounts).where(inArray(accounts.id, [...by.keys()])) : []
  return people.map((a) => ({ a, x: summarise(by.get(a.id)!) })).filter(({ x }) => x.due > 0).sort((p, q) => q.x.due - p.x.due).map(({ a, x }) => ({ Customer: a.name, Phone: a.phone, Bills: x.open.length, Due: fromPaise(x.due), Overdue: fromPaise(x.overdue), 'Days late': x.days, 'Promised on': a.promisedOn }))
}
