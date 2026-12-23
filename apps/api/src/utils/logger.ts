import { pino } from 'pino'
import { env, isProd } from '../config/env.ts'
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : isProd ? 'info' : 'warn',
  redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-edge-key"]', 'res.headers["set-cookie"]'],
})
