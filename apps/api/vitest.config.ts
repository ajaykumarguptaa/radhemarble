import { defineConfig } from 'vitest/config'
// Each worker gets its own database, so files run side by side without sharing rows.
export default defineConfig({ test: { env: { NODE_ENV: 'test' }, globalSetup: './tests/global-setup.ts', setupFiles: './tests/worker-db.ts', maxWorkers: 3, testTimeout: 20_000, hookTimeout: 30_000 } })
