import type { ErrorRequestHandler, RequestHandler } from 'express'
import { createHash, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import multer from 'multer'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../config/env.ts'
import { AppError, forbidden } from '../utils/errors.ts'
import { logger } from '../utils/logger.ts'

/**
 * CSRF defence next to SameSite=Lax: writes must carry a header that a cross-site
 * form cannot set, and any Origin must be one of ours.
 */
export const csrfGuard: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  const origin = req.get('origin')
  if (req.get('x-requested-with') !== 'showroom' || (origin && !env.WEB_ORIGINS.includes(origin))) {
    return next(forbidden('Request blocked: untrusted origin'))
  }
  next()
}
const sameText = (a: string, b: string) => { const x = createHash('sha256').update(a).digest(), y = createHash('sha256').update(b).digest(); return timingSafeEqual(x, y) }
/** Behind the Cloudflare worker every request comes from Cloudflare, so the visitor's own address is taken from the worker, and only from it. */
export const edgeClient = (secret = env.EDGE_SECRET): RequestHandler => (req, _res, next) => {
  const key = req.get('x-edge-key'), ip = req.get('x-client-ip')
  if (secret && key && ip && isIP(ip) && sameText(key, secret)) Object.defineProperty(req, 'ip', { value: ip, configurable: true })
  next()
}
export const limiter = (limit: number, minutes: number) =>
  rateLimit({
    windowMs: minutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
    handler: (_req, _res, next) => next(new AppError(429, 'rate_limited', 'Too many requests. Please try again shortly.')),
  })

const PG: Record<string, [number, string, string]> = {
  '23505': [409, 'duplicate', 'That value is already in use'],
  '23503': [409, 'in_use', 'This record is linked to other records'],
  '23514': [409, 'constraint', 'That change would break a data rule'],
  '22P02': [400, 'bad_request', 'Invalid value'],
}
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } }); return
  }
  if (err instanceof z.ZodError) {
    const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    res.status(400).json({ error: { code: 'validation', message: issues[0] ? `${issues[0].path ? issues[0].path + ': ' : ''}${issues[0].message}` : 'Invalid input', details: issues } }); return
  }
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: { code: 'upload', message: err.code === 'LIMIT_FILE_SIZE' ? 'Images must be 10 MB or smaller' : 'Invalid upload' } }); return
  }
  const pg = PG[err?.cause?.code ?? err?.code]
  if (pg) { res.status(pg[0]).json({ error: { code: pg[1], message: pg[2] } }); return }
  if (typeof err?.status === 'number' && err.status < 500) {
    res.status(err.status).json({ error: { code: 'bad_request', message: 'Malformed request' } }); return
  }
  logger.error({ err, url: req.originalUrl }, 'Unhandled error')
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } })
}
