// The identity seam.
//
// This build ships the login decision's option 3: no sign-in, but identity exists from the first call.
// A caller POSTs /api/v1/identity once and gets an opaque bearer token plus a user id; every other
// call carries it. Swapping in real accounts later means replacing resolve() and create() with a
// session/JWT check and a sign-up flow. Nothing in the engine, store or routes reads the user
// object beyond `id`, so no rewrite is needed.
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { fail } from './http.js'

// Only a hash of the token is stored, so a database leak does not hand over live sessions.
const digest = (token) => createHash('sha256').update(String(token)).digest('hex')

export function makeIdentity(store) {
  return {
    async create() {
      const id = `u-${randomUUID()}`
      const token = `pm_${randomBytes(24).toString('base64url')}`
      const createdAt = new Date().toISOString()
      await store.createUser({ id, kind: 'anonymous', created_at: createdAt })
      await store.createToken(digest(token), id)
      return { user_id: id, token, kind: 'anonymous', created_at: createdAt, note: 'No sign-in in this build. Keep the token; it is the only handle on this candidate\'s interviews.' }
    },

    // Resolves the caller, or returns an error response for the router to send.
    async resolve(headers) {
      const token = (headers.authorization || headers.Authorization || '').replace(/^Bearer\s+/i, '').trim()
      if (!token) return { error: fail(401, 'identity_required', 'Call POST /api/v1/identity once, then send the token as "Authorization: Bearer <token>".') }
      const userId = await store.getUserIdByToken(digest(token))
      if (!userId) return { error: fail(401, 'identity_required', 'That token is not recognised. Create a new identity with POST /api/v1/identity.') }
      const user = await store.getUser(userId)
      if (!user) return { error: fail(401, 'identity_required', 'That identity no longer exists.') }
      return { user }
    },
  }
}
