import { Router, type Request, type RequestHandler, type Response } from 'express'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from '../db/client.ts'
import { actor, CART_COOKIE, cookieOptions, requireUser, SESSION_COOKIE } from '../middleware/auth.ts'
import { limiter } from '../middleware/http.ts'
import * as auth from '../modules/auth/auth.service.ts'
import { mergeGuestCart } from '../modules/cart/cart.service.ts'
import { audit } from '../utils/audit.ts'
import { phoneInput } from '../utils/misc.ts'
import { getSettings } from '../modules/settings/settings.service.ts'
import { forbidden, viewOnly } from '../utils/errors.ts'

const password = z.string().min(10, 'Use at least 10 characters').max(200)
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')).pipe(z.string().max(254))
export const authRoutes = Router()
async function startSession(req: Request, res: Response, userId: string) {
  if (req.sessionToken) await auth.destroySession(req.sessionToken)
  const token = await auth.createSession(userId, req.get('user-agent'))
  await mergeGuestCart(userId, req.cookies?.[CART_COOKIE])
  res.clearCookie(CART_COOKIE, { ...cookieOptions(), maxAge: undefined })
  res.cookie(SESSION_COOKIE, token, cookieOptions())
  res.json({ user: await auth.getSessionUser(token) })
}
authRoutes.get('/me', (req, res) => { res.json({ user: req.user ?? null }) })
authRoutes.post('/register', limiter(10, 60), async (req, res) => {
  if ((await getSettings()).shop.viewOnly) throw viewOnly()
  const input = z.object({ name: z.string().trim().min(2).max(120), email, password, phone: phoneInput.optional().or(z.literal('').transform(() => undefined)) }).parse(req.body)
  await startSession(req, res, await auth.register(input))
})
authRoutes.post('/login', limiter(10, 15), async (req, res) => {
  const i = z.object({ email, password: z.string().min(1).max(200) }).parse(req.body)
  await startSession(req, res, await auth.login(i.email, i.password))
})
authRoutes.post('/logout', async (req, res) => {
  if (req.sessionToken) await auth.destroySession(req.sessionToken)
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined }).status(204).end()
})
authRoutes.patch('/me', requireUser, async (req, res) => {
  const i = z.object({ name: z.string().trim().min(2).max(120), phone: phoneInput.nullish().or(z.literal('').transform(() => null)) }).parse(req.body)
  await db.update(schema.users).set(i).where(eq(schema.users.id, actor(req).id))
  res.json({ user: await auth.getSessionUser(req.sessionToken!) })
})
authRoutes.post('/password', requireUser, limiter(10, 15), async (req, res) => {
  const i = z.object({ current: z.string().min(1).max(200), next: password }).parse(req.body)
  await auth.changePassword(actor(req).id, i.current, i.next, req.sessionToken!)
  await audit(req, 'password_changed', 'users', actor(req).id); res.status(204).end()
})
const superAdmin: RequestHandler = (req, _res, next) => next(req.user?.role?.key === 'super_admin' ? undefined : forbidden())
authRoutes.get('/recovery-code', requireUser, superAdmin, async (req, res) => { const [u] = await db.select({ madeAt: schema.users.recoveryMadeAt }).from(schema.users).where(eq(schema.users.id, actor(req).id)); res.json({ madeAt: u?.madeAt ?? null, gstin: !!(await getSettings()).business.gstin }) })
authRoutes.post('/recovery-code', requireUser, superAdmin, limiter(10, 15), async (req, res) => {
  const code = await auth.newRecoveryCode(actor(req).id, z.object({ password: z.string().min(1).max(200) }).parse(req.body).password)
  await audit(req, 'recovery_code_made', 'users', actor(req).id); res.status(201).json({ code })
})
authRoutes.post('/recover', limiter(5, 60), async (req, res) => {
  const i = z.object({ email, gstin: z.string().min(1).max(20), code: z.string().min(1).max(60), next: password }).parse(req.body)
  try { const u = await auth.recover(i, (await getSettings()).business.gstin); await audit(req, 'password_recovered', 'users', u.id, { email: u.email }) } catch (e) { await audit(req, 'recovery_failed', 'users', null, { email: i.email }); throw e }
  res.status(204).end()
})
