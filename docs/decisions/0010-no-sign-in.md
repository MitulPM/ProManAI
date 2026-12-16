# 0010 - No sign-in in this build, identity seam kept

## Status
Decided, 2026-12-14.

## Context
The login decision is open. Its own recommendation was option 3: start public, add accounts only when a
feature genuinely needs identity. Peer mocks and shared experiences are the first features that do; a
single-candidate interview is not.

Building real authentication now would have meant passwords, verification, reset, sessions across
devices and a data-protection story, all before anyone has used the interview.

## Decision
No sign-in. A caller makes one call, `POST /api/v1/identity`, and gets an opaque token and a user id.
Every other call carries the token as a bearer token. The token is stored only as a SHA-256 hash, and
each token sees only its own interviews.

The engine, the store and the routes read nothing about a user beyond its id. Adding accounts later
means replacing one module, `backend/src/identity.js`, with a session or JWT check and a sign-up flow.

## Consequences
- A candidate can start practising immediately, which is what the prototype argued for.
- Progress belongs to a browser, not a person. Losing the token loses the history.
- The API is one `Authorization` header away from real accounts, which is the point.
- Anything that needs two people, like peer mocks, still needs the real decision.

## Update, 2026-12-16
The deployed preview follows this record. `POST /api/v1/identity` answers 201 with an anonymous user and
a `pm_` token, the token is the only handle on that candidate's interviews, and `/api/v1/me` returns the
user id, kind and creation time.

## Related
- [../login-decision.md](../login-decision.md)
- [../backend-rest.md](../backend-rest.md)
