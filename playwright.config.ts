import { defineConfig } from '@playwright/test'
const API = 4100, WEB = 5183, server = process.env.TEST_DATABASE_SERVER ?? 'postgres://localhost:5432'
// This account exists only in the throwaway database that reset-db.mjs creates.
process.env.E2E_EMAIL ??= 'e2e-admin@showroom.test'
process.env.E2E_PASSWORD ??= 'e2e-only-password'
const env = { NODE_ENV: 'test', PORT: String(API), DATABASE_URL: `${server}/showroom_e2e_test`, WEB_ORIGINS: `http://localhost:${WEB}`, PUBLIC_WEB_URL: `http://localhost:${WEB}`, ADMIN_EMAIL: process.env.E2E_EMAIL, ADMIN_PASSWORD: process.env.E2E_PASSWORD }
export default defineConfig({
  testDir: 'e2e', outputDir: 'test-results', timeout: 90_000, fullyParallel: true, workers: process.env.CI ? 2 : 6, reporter: 'list',
  use: { baseURL: `http://localhost:${WEB}`, channel: process.env.CI ? undefined : 'chrome', screenshot: 'only-on-failure', actionTimeout: 10_000, contextOptions: { reducedMotion: 'reduce' } },
  projects: [{ name: 'flows', testMatch: /flows/ }, { name: 'motion', testMatch: /motion/, dependencies: ['flows'] }, { name: 'responsive', testMatch: /responsive/, dependencies: ['motion'] }, { name: 'view-only', testMatch: /view-only/, dependencies: ['responsive'] }, { name: 'website', testMatch: /website/, dependencies: ['view-only'] }, { name: 'tools', testMatch: /tools/, fullyParallel: false, dependencies: ['website'] }, { name: 'godowns', testMatch: /godowns/, dependencies: ['tools'] }, { name: 'stock', testMatch: /stock/, dependencies: ['godowns'] }, { name: 'dues', testMatch: /dues|seo|listing|password|mistri/, dependencies: ['stock'] }],
  webServer: [
    { command: 'node ../../e2e/reset-db.mjs && npx tsx src/db/migrate.ts && npx tsx src/db/seed.ts && npx tsx src/server.ts', cwd: 'apps/api', env, url: `http://localhost:${API}/api/v1/categories`, timeout: 60_000 },
    // The production build is what gets tested.
    { command: `npx vite build --outDir ../../test-results-web --emptyOutDir && npx vite preview --outDir ../../test-results-web --port ${WEB} --strictPort`, cwd: 'apps/web', env: { NODE_ENV: 'production', API_URL: `http://localhost:${API}` }, url: `http://localhost:${WEB}` },
  ],
})
