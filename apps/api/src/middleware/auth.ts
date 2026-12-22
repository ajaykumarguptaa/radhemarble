import type { CookieOptions, Request, RequestHandler } from 'express'
import type { Permission } from '@showroom/shared'
import { env, isProd } from '../config/env.ts'
import { getSessionUser, SESSION_DAYS, type AuthUser } from '../modules/auth/auth.service.ts'
import { forbidden, unauthorized } from '../utils/errors.ts'

declare global { namespace Express { interface Request { user?: AuthUser; sessionToken?: string } } }
export const SESSION_COOKIE = 'sr_session'
export const CART_COOKIE = 'sr_cart'
export const cookieOptions = (days = SESSION_DAYS): CookieOptions => ({
  httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', maxAge: days * 864e5, ...(env.COOKIE_DOMAIN && { domain: env.COOKIE_DOMAIN }),
})
export const loadUser: RequestHandler = async (req, _res, next) => {
  const token = req.cookies?.[SESSION_COOKIE]
  if (typeof token === 'string' && token) {
    const user = await getSessionUser(token)
    if (user) { req.user = user; req.sessionToken = token }
  }
  next()
}
export const requireUser: RequestHandler = (req, _res, next) => next(req.user ? undefined : unauthorized())
export const requireStaff: RequestHandler = (req, _res, next) => next(!req.user ? unauthorized() : req.user.role ? undefined : forbidden())
/** Passes when the user holds ANY of the listed permissions. */
export const can = (...perms: Permission[]): RequestHandler => (req, _res, next) =>
  next(!req.user ? unauthorized() : perms.some((p) => req.user!.permissions.includes(p)) ? undefined : forbidden())
export const actor = (req: Request) => req.user!
