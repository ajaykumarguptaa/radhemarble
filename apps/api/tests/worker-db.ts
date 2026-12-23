import { workerUrl } from './db-url.ts'
process.env.DATABASE_URL = workerUrl(Number(process.env.VITEST_POOL_ID ?? 1))
