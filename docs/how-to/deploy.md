# Deploy it

Vercel hosts the site and the backend. Neon holds the data. Two environment variables on the Vercel
project are the whole configuration.

## The deployment that exists

| | |
|---|---|
| URL | `https://promanai-prototype-git-features-saaduryas-projects.vercel.app` |
| What it is | A Vercel **branch preview** of `Features` at commit `36d2a2d`, which carries the same code as `backend-service`. Not production: nothing has been promoted, and `main` does not have this work |
| API base | `<that URL>/api/v1` |
| Store | `postgres`, the Neon database from [decision 0008](../decisions/0008-storage-neon-postgres.md) |
| Question source | `sheet`: 769 questions, 5 focus areas, 10 industries, fetched in 383 ms |
| Model providers | all four `stub` |
| Object storage | `memory`, `durable: false`. `RETAIN_AUDIO` is false, so nothing is written today |
| Rules in force | the defaults: 20 minutes, 5 follow-ups, 2 skips, a 2-minute drop, 5 evaluation attempts, 30-day retention |
| Rubric | `v0-draft-2026-12` |

### What was run through it on 2026-12-16

One interview, by hand, against `/api/v1`:

| Step | Result |
|---|---|
| `POST /identity` | 201, an anonymous user and a `pm_` token |
| `GET /libraries` | 2 levels, 3 difficulties, 5 focus areas of 5 competencies each, 10 industries |
| `POST /sessions` (PM, cross-industry, metrics) | 200, question `PM-0172`, 20 minutes on the clock, `difficulty: medium` |
| `POST /sessions/:id/turns/end` (TURN_END, transcript, 3 s silence, audio timing) | a follow-up, decided by `rules`; `follow_ups_remaining: 4` |
| `POST /sessions/:id/end` | `completed`, `end_reason: user_ended` |
| `POST /sessions/:id/evaluation` | `ready`, `stub-evaluator-1`, overall 2.7, 5 competency scores, `delete_after` 30 days out |
| `GET /sessions/:id/report` | the report and a 4-turn transcript |
| `POST /plans` | a 4-item plan, 480 minutes |
| `GET /progress` | 1 interview taken, 1 scored, per-competency averages, history |
| `GET /sessions/:id/audio` | `retain_audio: false`, one metadata-only segment, `storage.driver: memory` |
| `POST /sessions/:id/speech` | `provider: stub`, the text and a duration estimate, no audio |
| `PATCH /sessions/:id` | 405, as designed |

Two things that deployment does not have yet: a MEGA session for object storage (`MEGA_SESSION`), and any
real model key. Neither changes the API's shape.

## 1. Create the database

1. Create a Neon project and a database. The free tier is enough for this.
2. Copy the pooled connection string. It ends with `?sslmode=require`.
3. Apply the schema:

```
DATABASE_URL='postgresql://...neon.tech/neondb?sslmode=require' npm run db:migrate
```

The migration creates seven tables and is safe to run more than once: `users`, `tokens`, `sessions`,
`turns`, `evaluations`, `plans`, `audio_segments`.

Neon is the database this project is built against. If it is ever replaced, it is one environment
variable, not a rebuild: the store is one interface with two implementations, and the engine never
touches SQL directly.

## 2. Connect Vercel

The repository deploys to Vercel as a static site plus one catch-all function, `api/[...path].js`, which
hands every `/api/*` call to the same router the tests use. `vercel.json` keeps `/api/` out of the
single-page-app rewrite and gives the function a 60 second `maxDuration`, because an evaluation call
waits for the strong model.

Set these on the Vercel project, for the branch you want to build:

| Variable | Value | Why |
|---|---|---|
| `STORE` | `postgres` | Without it the service uses memory, which does not survive between invocations |
| `DATABASE_URL` | the Neon string | Where the data goes |
| `QUESTIONS_SOURCE` | `auto` (default) | Leave it: the sheet is read, the repo files are the fallback |
| `EVALUATOR_PROVIDER` and its key | only when a key exists | Otherwise the stub evaluator scores the interview |
| `RETAIN_AUDIO` | leave it unset | Raw voice retention is still an open decision. Setting it to `true` needs a storage driver below |
| `STORAGE_DRIVER` and its settings | leave it unset | Only used with `RETAIN_AUDIO=true`. `mega` with `MEGA_SESSION` (the live account is set up, see [mega-storage.md](mega-storage.md)), `s3` with endpoint, bucket and keys, or `local`, which a serverless host cannot keep |

Then deploy the branch. Do not promote it to production until the team has run one interview through it.

## 3. Check it

```
curl -s https://<deployment>/api/v1/health | jq
```

What good looks like:

- `"ok": true`
- `"store": "postgres"`
- `"question_source": {"kind": "sheet", "count": 769, ...}`
- `"models"` showing `real: false` for anything without a key

Then run one interview through the UI, or by hand:

```
curl -s -X POST https://<deployment>/api/v1/identity
curl -s -X POST https://<deployment>/api/v1/sessions -H "authorization: Bearer <token>" \
  -H 'content-type: application/json' \
  -d '{"level":"APM","industry":"cross-industry","focus_area":"product-sense"}'
```

## Housekeeping

- Evaluation data is deleted 30 days after it is created, purged on every evaluation read. A scheduled
  job running `npm run db:purge` is the belt-and-braces path.
- If the plan caps function duration below 60 seconds, run the evaluation on a queue and let the client
  poll `GET /sessions/:id/evaluation`.

## What is not done yet

- **Production.** The preview is not promoted, and `main` does not carry this work. Promotion is a
  separate step, after the team has run an interview through the preview.
- **Object storage on the deployment.** `MEGA_SESSION` is not set there, so the driver is `memory`. With
  `RETAIN_AUDIO=true` and no durable driver, an audio object would be gone with the invocation.
- **Real models.** No key is set on the deployment; all four slots are stubs.
- **A second environment.** There is no staging project. The branch preview is the staging story.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`, and against the deployed preview. Owner: Saadurya._
