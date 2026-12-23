import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import { sql } from 'drizzle-orm'
import { env } from './config/env.ts'
import { db } from './db/client.ts'
import { loadUser } from './middleware/auth.ts'
import { csrfGuard, edgeClient, errorHandler, limiter } from './middleware/http.ts'
import { adminRoutes } from './routes/admin.routes.ts'
import { authRoutes } from './routes/auth.routes.ts'
import { sitemap, storeRoutes, webhookHandler } from './routes/store.routes.ts'
import { notFound } from './utils/errors.ts'
import { logger } from './utils/logger.ts'

export function createApp() {
  const app = express()
  app.set('trust proxy', env.TRUST_PROXY)
  // For hosts that ask every few seconds: it leaves the database alone, so a sleeping one can stay asleep.
  app.get('/live', (_req, res) => { res.json({ ok: true }) })
  app.use(edgeClient())
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
  app.use(pinoHttp({ logger, autoLogging: env.NODE_ENV !== 'test' }))
  app.get('/health', async (_req, res) => { await db.execute(sql`select 1`); res.json({ ok: true }) })
  app.get('/sitemap.xml', sitemap)
  app.post('/api/v1/webhooks/payments/:provider', express.raw({ type: '*/*', limit: '1mb' }), webhookHandler)
  app.use(cors({ origin: env.WEB_ORIGINS, credentials: true, maxAge: 600 }))
  app.use(limiter(600, 5), express.json({ limit: '1mb' }), cookieParser(), csrfGuard)
  // Private unless a public route says otherwise, so no CDN can store personal data.
  app.use('/api/v1', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() }, loadUser)
  app.use('/api/v1/auth', authRoutes)
  app.use('/api/v1/admin', adminRoutes)
  app.use('/api/v1', storeRoutes)
  app.use(() => { throw notFound('Endpoint') })
  app.use(errorHandler)
  return app
}
