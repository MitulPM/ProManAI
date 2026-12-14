// Deletes evaluation data past its retention window. Run it from a daily cron; the service also purges
// on every evaluation read, so this is the belt-and-braces path.
//   DATABASE_URL=postgres://... node backend/scripts/purge.js
import { makeStore } from '../src/store/index.js'
import { readConfig } from '../src/config.js'

const cfg = readConfig()
const store = await makeStore(cfg)
const removed = await store.purgeExpired(Date.now())
console.log(`purged ${removed} expired record(s) from the ${store.kind} store (retention ${cfg.evaluationRetentionDays} days)`)
if (store.kind === 'postgres' && store.pool) await store.pool.end()
