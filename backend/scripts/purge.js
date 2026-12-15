// Deletes evaluation data and retained audio past their retention window. Run it from a daily cron;
// the service also purges records on every evaluation read, so this is the belt-and-braces path.
//   DATABASE_URL=postgres://... node backend/scripts/purge.js
import { makeStore } from '../src/store/index.js'
import { makeStorage } from '../src/storage/index.js'
import { readConfig } from '../src/config.js'

const cfg = readConfig()
const store = await makeStore(cfg)
const storage = await makeStorage(cfg)

// Objects first: a record whose bytes are already gone is harmless, the reverse is a leak.
const expired = await store.listExpiredAudio(Date.now())
let objects = 0
for (const segment of expired) {
  const key = segment.storage?.key
  if (!key) continue
  try { if (await storage.remove(key)) objects++ }
  catch (e) { console.warn(`could not remove ${key} from ${storage.kind}: ${e.message}`) }
}

const removed = await store.purgeExpired(Date.now())
console.log(`purged ${removed} expired record(s) and ${objects} stored object(s) from the ${store.kind} store and the ${storage.kind} storage (retention ${cfg.evaluationRetentionDays} days)`)
if (store.kind === 'postgres' && store.pool) await store.pool.end()
