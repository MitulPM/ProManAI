// Creates the tables. Safe to run more than once.
//   DATABASE_URL=postgres://... node backend/scripts/migrate.js
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Nothing to migrate.')
  process.exit(1)
}
const pg = await import('pg')
const Pool = pg.Pool || pg.default?.Pool
const pool = new Pool({ connectionString: url, ssl: /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } })
const schema = readFileSync(join(here, '..', 'src', 'store', 'schema.sql'), 'utf8')
for (const statement of schema.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
  await pool.query(statement)
  console.log('ok:', statement.split('\n')[0].slice(0, 70))
}
await pool.end()
console.log('schema applied')
