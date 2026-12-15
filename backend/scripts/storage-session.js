// Prints a MEGA session string for MEGA_SESSION, so a serverless host does not have to log in with a
// password on every cold start.
//   MEGA_EMAIL=you@example.com MEGA_PASSWORD=... node backend/scripts/storage-session.js
// Treat the output like a password: it is a live login for the account until it is revoked.
import { Storage } from 'megajs'

const email = process.env.MEGA_EMAIL
const password = process.env.MEGA_PASSWORD
if (!email || !password) {
  console.error('Set MEGA_EMAIL and MEGA_PASSWORD for the account first, then run this again.')
  process.exit(1)
}

const storage = new Storage({ email, password })
await storage.ready
const info = await storage.getAccountInfo().catch(() => null)
if (info) console.error(`account: ${storage.email}  used ${Math.round((info.spaceUsed / info.spaceTotal) * 100)}% of ${Math.round(info.spaceTotal / 1e9)} GB`)
console.error('\nMEGA_SESSION (keep it secret, do not commit it):\n')
console.log(JSON.stringify(storage.toJSON()))
// No storage.close() here: closing logs the session out, which invalidates the string just printed.
process.exit(0)
