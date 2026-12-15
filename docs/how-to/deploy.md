# Deploy it

Vercel hosts the site and the backend. Neon holds the data. Two environment variables on the Vercel
project are the whole configuration.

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

The repository already deploys to Vercel as a static site. The backend is one catch-all function,
`api/[...path].js`, which hands every `/api/*` call to the same router the tests use. `vercel.json`
keeps `/api/` out of the single-page-app rewrite and gives the function a 60 second `maxDuration`,
because an evaluation call waits for the strong model.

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

Nothing has been deployed. The configuration, the schema and the function are written and tested; the
Vercel project's environment and the Neon database are the two things left, and both are account actions.

_Last verified: 2026-12-14 against branch `backend-service`. Owner: Saadurya._
