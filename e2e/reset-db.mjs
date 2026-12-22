// Drops and recreates the database used only by the end-to-end tests.
import pg from 'pg'
const url = new URL(process.env.DATABASE_URL), name = url.pathname.slice(1)
if (!name.endsWith('_e2e_test')) throw new Error(`Refusing to reset "${name}"`)
url.pathname = '/postgres'
const c = new pg.Client({ connectionString: url.toString() }); await c.connect()
await c.query(`drop database if exists "${name}" with (force)`); await c.query(`create database "${name}"`); await c.end()
