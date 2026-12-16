# 0011 - Interview audio on free cloud storage: MEGA

## Status
Decided, 2026-12-15. Provider chosen from the two the team named (TeraBox, MEGA).

Update, 2026-12-15: a MEGA account exists for this (`mysticviolet2026@gmail.com`, free plan, folder
`ProManAI`), the session string is set outside the repository, and the driver passed a live put, read
back, SHA-256 check, list and delete against it. MEGA's developer approval (clause 23) is drafted and
not yet sent. Setup and limits: [../how-to/mega-storage.md](../how-to/mega-storage.md).

## Context
The database question was settled in 0008: records live in Neon Postgres, free tier. Records are not
files. Interview audio is a file, and the owner asked for it to sit on free cloud storage rather than a
paid bucket, naming TeraBox and MEGA after a team discussion about whether free cloud can be trusted
for this at all.

What the backend actually needs is small: write one audio segment per answer, read it back when the
candidate plays an answer, delete it when retention expires. The service is a Node process on Vercel,
so whatever is chosen has to be reachable from a server with an HTTP API, not from a desktop client.

## What each candidate offers a server

| | MEGA | TeraBox |
|---|---|---|
| Official API | Yes. MEGA publishes an SDK (C++ client access engine) and documents its API at mega.io/developers | Yes, an Open Platform: OAuth 2.0, then file APIs under `/openapi` and a sharded upload API |
| Access for a third-party app | An account works immediately; the Terms require registering at MEGA's developer registration page and getting the application approved before it is published or made available (clause 23) | `client_id`, `client_secret` and `private_secret` are applied for from TeraBox; the integration document is written for apps that send users through a login page |
| Client from Node | `megajs` 1.3.10, the maintained Node client for MEGA's API | No maintained Node client. The API would be written against directly |
| Free storage | 20 GB | 1 TB advertised |
| Upload cost | Uploads use storage quota, not transfer quota | Not stated in the integration document |
| Read cost | Downloads count against a transfer limit measured per IP over six hours for free accounts, and only once a file has been fully transferred more than 10 times | Not stated |
| Token lifetime | A session string can be reused until revoked | `access_token` lives 2 days, `refresh_token` 30 days, so a server must refresh on a schedule |
| Small files | No minimum | Sharded upload requires each shard to be larger than 4 MB, which a 150 KB answer segment is not |

TeraBox is not impossible, but for this build it needs a vendor application that only TeraBox can
approve, a refresh-token cycle that has to run every two days, and a shard rule that fights the size of
an answer. MEGA needs an account and a session string, and its client is a maintained package.

## Decision
Object storage sits behind one interface with four drivers, selected by `STORAGE_DRIVER`:

| Driver | What it is | When |
|---|---|---|
| `memory` (default) | Objects in the process | Development and tests. Nothing survives a restart |
| `local` | A directory on the instance | One long-running server, such as `node backend/server.js` |
| `mega` | A free MEGA account, 20 GB | The cloud option for this build |
| `s3` | Any S3-compatible bucket: Cloudflare R2, Backblaze B2, Supabase, MinIO, S3 | The fallback if MEGA's approval requirement blocks the product |

The interface is `put`, `get`, `head`, `remove`, `list`, and `describe`. The engine only ever calls it,
so moving to another provider is a configuration change, not a code change.

MEGA is configured with `MEGA_SESSION` (a session string, printed by `npm run storage:session`) or with
`MEGA_EMAIL` and `MEGA_PASSWORD` for local runs, plus `MEGA_FOLDER` (default `ProManAI`). Files are
stored flat inside that folder, one file per segment, named after the object key with `/` replaced by
`__`, because MEGA has a single namespace per account.

## Consequences
- Nothing is paid for: MEGA's free plan is 20 GB. At roughly 150 KB per answer and ten answers per
  interview, that is on the order of 13,000 interviews before storage is the constraint (an estimate,
  not a measurement).
- Audio bytes are only written when `RETAIN_AUDIO=true`. That decision is still open (retention and
  consent, brief 13.6), so the default build writes metadata only and stores nothing.
- The bytes never leave the server: `GET /api/v1/sessions/:id/audio/:segment_id` reads the object and
  returns it base64 to the authenticated owner. No public link is created, so nothing on MEGA is shared.
- MEGA is not built to be a backend for a busy application: one session, a flat namespace, and no
  concurrency story. That is acceptable for a prototype and is a reason to move to `s3` before scale.
- The deployment does not have `MEGA_SESSION` set, so the preview's driver is `memory` (`durable: false`
  on `/api/v1/health`). `RETAIN_AUDIO` is false there, so no audio object is written at all today.
- The MEGA driver is tested against a fake client in the test suite, and was then run against the live
  account: `npm run storage:check` writes one small object, reads it back, compares the SHA-256, lists
  it and deletes it. That check passes as of 2026-12-15.
- TeraBox stays a candidate if the team wants it, as a fifth driver, once an application is approved.

## Related
- [0008](0008-storage-neon-postgres.md) - where the records live
- [../stack.md](../stack.md)
- [../backend-rest.md](../backend-rest.md)
