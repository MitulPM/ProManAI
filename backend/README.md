# ProManAI backend

A running service the front end can call today: sessions, turns, the TURN_END boundary, evaluation,
report, plan. It runs with no database and no API keys, and each model swaps to a real provider with
one environment variable.

- REST reference for the front end: [../docs/backend-rest.md](../docs/backend-rest.md)
- Every technology with its exact version, the platforms and where each kind of data sits: [../docs/stack.md](../docs/stack.md)
- Design it implements: the backend handover brief, and
  [../docs/target-voice-architecture.md](../docs/target-voice-architecture.md) in the docs pack.

## Run it

```
npm install            # once, for the repo's existing dependencies
npm run api:backend    # http://localhost:8788/api/v1
npm run test:backend   # 22 end-to-end tests, no network, no keys
```

Node 20 or newer. No build step, no framework, and no dependency is loaded unless you ask for it
(`pg` only when `STORE=postgres`).

First call, then the token goes in every request:

```
curl -s -X POST http://localhost:8788/api/v1/identity
# { "user_id": "u-...", "token": "pm_...", ... }

curl -s -X POST http://localhost:8788/api/v1/sessions \
  -H "authorization: Bearer pm_..." -H 'content-type: application/json' \
  -d '{"level":"APM","industry":"fintech","focus_area":"metrics"}'
```

`GET /api/v1/health` says which store and which models are live.

## What is real and what is stubbed

Every model sits behind its own interface, and every one has a stub that needs no key. The service is
end to end with stubs; the swap is one variable each.

| Part | Stub (default) | Real |
|---|---|---|
| Turn detection | not on the server: the browser runs Silero VAD and sends TURN_END | same |
| Speech to text (`ASR_PROVIDER`) | a deterministic synthetic answer per focus area, flagged `synthetic: true` | any OpenAI-compatible transcription endpoint; default model `qwen3-asr-flash` on DashScope |
| Next question or follow-up (`LLM_PROVIDER`) | the same rules the prototype used: short or vague answer and quota left means follow up | any OpenAI-compatible chat API; default `qwen-flash` on DashScope compatible mode |
| Interviewer voice (`TTS_PROVIDER`) | text plus an estimated duration, no audio: speak it with the browser voice | any OpenAI-compatible `/audio/speech` |
| Evaluation (`EVALUATOR_PROVIDER`) | a transparent heuristic scorer over answer length and keyword hits | Anthropic Messages API (default `claude-sonnet-5-5`, `anthropic-version: 2026-10-21`) or an OpenAI-compatible model |

The stubs are not pretending. Each says so in the response (`provider: "stub"`, `synthetic: true`),
`/health` lists them, and a report carries the model that produced it.

## Storage

- **`memory`** (default): no database. Resets when the process restarts. Add `DATA_FILE=backend/.data/local.json`
  to survive a restart on one long-running instance.
- **`postgres`**: Neon or any Postgres. Required for Vercel, where each request may land on a fresh
  instance.

```
DATABASE_URL='postgresql://...neon.tech/neondb?sslmode=require' npm run db:migrate
STORE=postgres DATABASE_URL='postgresql://...' npm run api:backend
```

The schema is [src/store/schema.sql](src/store/schema.sql): each entity keeps its document in `data jsonb`,
with the columns needed for lookups and retention beside it. Both stores implement the same interface,
so the engine has one behaviour. The Postgres path is covered by tests against a fake client; it has not
been run against a live Neon database, because that needs an account.

Evaluation data carries `delete_after` (30 days by default) and is purged on every evaluation read;
`npm run db:purge` does it from a cron as well.

### Object storage (interview audio)

The database holds records; this holds files. One file per audio segment, and only when
`RETAIN_AUDIO=true`, because raw voice retention is still an open decision.

| `STORAGE_DRIVER` | What it is | Use it for |
|---|---|---|
| `memory` (default) | Objects in the process | Development and tests |
| `local` | A directory (`STORAGE_LOCAL_DIR`, default `.data/objects`) | One long-running server |
| `mega` | A free MEGA account, 20 GB | The cloud option: `MEGA_SESSION`, or `MEGA_EMAIL` + `MEGA_PASSWORD`, and `MEGA_FOLDER` |
| `s3` | Any S3-compatible bucket: Cloudflare R2, Backblaze B2, Supabase, MinIO, S3 | The fallback: `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` |

```
# a session string for MEGA_SESSION, so a serverless host does not log in with a password
MEGA_EMAIL=you@example.com MEGA_PASSWORD=... npm run storage:session

STORAGE_DRIVER=mega MEGA_SESSION='{"..."}' RETAIN_AUDIO=true npm run api:backend
```

The signature for the `s3` driver is computed in `src/storage/sigv4.js` with no dependency, and its
expected values in the tests were produced independently with botocore. The `mega` driver uses
`megajs`, imported only when that driver is selected. Both are covered by tests against fakes, and the
`mega` driver was also run against the live account: `npm run storage:check` writes one small object,
reads it back, compares the SHA-256, lists it and deletes it. The `s3` driver has not been run against a
live bucket.

Two things that bite when setting MEGA up: a session string restores the login but not the file tree
(the driver reloads once on connect), and `storage.close()` logs the session out, so the script that
prints a session string exits instead of closing. See [../docs/how-to/mega-storage.md](../docs/how-to/mega-storage.md).

Audio is read back through `GET /api/v1/sessions/:id/audio/:segment_id`, for the owner only. No public
link is ever created on the provider. `npm run db:purge` deletes expired objects before their records.

## Deploy

Vercel hosts the site and the backend. `api/[...path].js` serves every `/api/*` route through the same
router the tests use, and `vercel.json` keeps `/api/` out of the SPA rewrite and gives the function a 60
second `maxDuration`, because an evaluation call waits for the strong model.

Set two variables on the Vercel project and deploy the branch:

```
STORE=postgres
DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require
```

`npm run db:migrate` creates the schema. Without `DATABASE_URL` a deployed function still answers, but its
memory store does not survive between invocations. Full steps: [../docs/how-to/deploy.md](../docs/how-to/deploy.md).

## Layout

```
backend/
  server.js              local HTTP server
  src/app.js             the router and every route
  src/session.js         the engine: clock, question order, follow-up quota, skips, ending
  src/evaluation.js      the evaluation pipeline and the guard around it
  src/plan.js            learning plan and progress
  src/questions.js       question library parser and selection
  src/guard.js           re-exports the prototype's guard: one set of rules for every AI word
  src/identity.js        the identity seam (no sign-in now, accounts later)
  src/store/             memory and Postgres stores, schema.sql
  src/ai/                asr, llm, tts, evaluator: one interface each, stub plus real adapter
  questions/*.md         the editable question libraries
  test/api.test.js       end-to-end tests for every rule in the brief
```

## Editing questions

`backend/questions/<focus-area>.md`, one block per question:

```
## ps-easy-01
difficulty: easy
levels: APM, PM
time_limit_s: 180
follow_ups: 2
question: You are the PM at {company}, which runs {context}. How would you improve it for {user}?
follow_up: Who are you deliberately not building for?
```

Placeholders come from the chosen industry: `{company}` `{context}` `{user}` `{metric}` `{tension}`.
Keep ids stable: sessions and reports reference them. A malformed file stops the service at boot with
the file and the question id in the message, rather than serving a broken question.

## Still open (not decided here)

These come from the brief's decision list. The build picks a documented default for each and marks it
so nobody mistakes it for a team decision:

| Open decision | What this build does | Where to change it |
|---|---|---|
| Login (13.1) | option 3: anonymous identity now, accounts later | `src/identity.js` |
| Storage and hosting (13.2) | Neon Postgres, no Supabase | `STORE`, `DATABASE_URL` |
| Evaluator model and who pays (13.3) | stub by default, Anthropic adapter ready | `EVALUATOR_PROVIDER` |
| Rubric (13.4) | five competencies per focus area, 1-5 in half steps, equal weights, overall = mean | `src/ai/evaluator.js` |
| Setup to difficulty (13.5) | APM easy, PM medium unless the client asks | `questions/_meta.json` |
| Raw voice retention (13.6) | metadata only, never the bytes | `RETAIN_AUDIO` |
| Partial report for an early end (13.7) | scored on whatever was submitted; zero answers means `422 no_answers` | `src/evaluation.js` |
| Silence thresholds (13.8) | client-side only, not in the backend | front end |
