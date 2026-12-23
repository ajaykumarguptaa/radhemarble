export const WORKERS = 3
/** These databases are truncated by the tests, so the name always ends in _test. */
export const workerUrl = (n: number) => { const u = new URL(process.env.TEST_DATABASE_SERVER ?? 'postgres://localhost:5432'); u.pathname = `/showroom_${((n - 1) % WORKERS) + 1}_test`; return u.toString() }
