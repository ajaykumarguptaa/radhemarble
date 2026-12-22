import { z } from 'zod'

const optional = z.string().trim().transform((v) => v || undefined).optional()
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  /** Empty: only the shop's own address. */
  WEB_ORIGINS: z.string().default('').transform((v) => v.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)),
  PUBLIC_WEB_URL: z.string().default('http://localhost:5173').transform((v) => v.trim().replace(/\/+$/, '')),
  /** Shared with the Cloudflare worker. Proves that the visitor address it passes on is real. */
  EDGE_SECRET: optional.refine((v) => !v || v.length >= 32, 'Use at least 32 characters'),
  COOKIE_DOMAIN: optional,
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  GOOGLE_PLACES_API_KEY: optional, GOOGLE_DAILY_LIMIT: z.coerce.number().int().min(0).default(30),
  CLOUDINARY_CLOUD_NAME: optional, CLOUDINARY_API_KEY: optional, CLOUDINARY_API_SECRET: optional,
})
const parsed = schema.safeParse(process.env)
if (!parsed.success) throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`)
export const env = { ...parsed.data, WEB_ORIGINS: parsed.data.WEB_ORIGINS.length ? parsed.data.WEB_ORIGINS : [parsed.data.PUBLIC_WEB_URL] }
export const isProd = env.NODE_ENV === 'production'
