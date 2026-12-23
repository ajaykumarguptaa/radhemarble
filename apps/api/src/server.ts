import { createApp } from './app.ts'
import { env } from './config/env.ts'
import { pool } from './db/client.ts'
import { logger } from './utils/logger.ts'

const server = createApp().listen(env.PORT, () => console.log(`API listening on http://localhost:${env.PORT}`))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  logger.info(`${signal}: finishing open requests`)
  server.close(() => void pool.end().then(() => process.exit(0)))
  setTimeout(() => process.exit(1), 10_000).unref()
})
