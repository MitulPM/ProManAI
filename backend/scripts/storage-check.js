// Proves the configured object store works, end to end, with the driver the service will use.
//   STORAGE_DRIVER=mega MEGA_SESSION=... node backend/scripts/storage-check.js
// Writes one small object, reads it back, checks the SHA-256, lists it, removes it, and confirms it is gone.
// Prints the driver, the key, the byte counts and the hash result. No secrets are printed.
import { createHash, randomUUID } from 'node:crypto'
import { readConfig } from '../src/config.js'
import { makeStorage } from '../src/storage/index.js'

const cfg = readConfig()
let storage
try { storage = await makeStorage(cfg) }
catch (e) {
  console.error(JSON.stringify({ driver: cfg.storage.driver, ok: false, error: String(e.message || e) }, null, 1))
  process.exit(1)
}
const key = `healthcheck/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.txt`
const body = Buffer.from(`ProManAI storage check ${new Date().toISOString()}\n`)
const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const expected = sha(body)

const steps = []
const fail = (step, error) => {
  steps.push({ step, ok: false, error: String(error?.message || error) })
  console.log(JSON.stringify({ driver: storage.describe(), key, steps }, null, 1))
  process.exit(1)
}

console.log(`driver: ${storage.kind}  ${JSON.stringify(storage.describe())}`)
try {
  const put = await storage.put(key, body, { contentType: 'text/plain' })
  steps.push({ step: 'put', ok: true, bytes: put.bytes, node: put.node || null })
} catch (e) { fail('put', e) }

try {
  const got = await storage.get(key)
  const same = sha(got.body) === expected
  steps.push({ step: 'get', ok: same, bytes: got.body.length, sha256_matches: same })
  if (!same) fail('get', new Error('the bytes read back are not the bytes written'))
} catch (e) { fail('get', e) }

try {
  const head = await storage.head(key)
  steps.push({ step: 'head', ok: head.exists === true, exists: head.exists, bytes: head.bytes })
} catch (e) { fail('head', e) }

try {
  const listed = await storage.list('healthcheck/')
  steps.push({ step: 'list', ok: listed.some((o) => o.key === key || o.key.endsWith(key)), count: listed.length })
} catch (e) { fail('list', e) }

try {
  const removed = await storage.remove(key)
  const after = await storage.head(key)
  const gone = after.exists === false
  steps.push({ step: 'remove', ok: removed === true && gone, removed, gone })
  if (!gone) fail('remove', new Error('the object is still there after remove'))
} catch (e) { fail('remove', e) }

console.log(JSON.stringify({ driver: storage.describe(), key, ok: steps.every((s) => s.ok), steps }, null, 1))
// The MEGA client keeps sockets open; nothing is left to do, so end the process deliberately.
process.exit(steps.every((s) => s.ok) ? 0 : 1)
