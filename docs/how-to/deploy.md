# Deploy it

Netlify hosts the site and the backend. Neon holds the data. Two environment variables on the Netlify
site are the whole configuration.

## 1. Create the database

1. Create a Neon project and a database. The free tier is enough for this.
2. Copy the pooled connection string. It ends with `?sslmode=require`.
3. Apply the schema:

```
DATABASE_URL='postgresql://...neon.tech/neondb?sslmode=require' npm run db:migrate
```

The migration creates six tables and is safe to run more than once:
`users`, `tokens`, `sessions`, `turns`, `evaluations`, `plans`, `audio_segments`.

## 2. Connect Netlify

`netlify.toml` in the repo root already says what to build and where to send the API:

```
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/api/*"
  to = "/.netlify/functions/api/:splat"
  status = 200
  force = true

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

Connect the repository in Netlify and pick the branch, or deploy from a terminal with the Netlify CLI.
Either way, set the environment:

| Variable | Value | Why |
|---|---|---|
| `STORE` | `postgres` | Without it the service uses memory, which does not survive between invocations |
| `DATABASE_URL` | the Neon string | Where the data goes |
| `QUESTIONS_SOURCE` | `auto` (default) | Leave it: the sheet is read, the repo files are the fallback |
| `EVALUATOR_PROVIDER` and its key | only when a key exists | Otherwise the stub evaluator scores the interview |

## 3. Check it

```
curl -s https://<site>/api/v1/health | jq
```

What good looks like:

- `"ok": true`
- `"store": "postgres"`
- `"question_source": {"kind": "sheet", "count": 769, ...}`
- `"models"` showing `real: false` for anything without a key

Then run one interview through the UI, or by hand:

```
curl -s -X POST https://<site>/api/v1/identity
curl -s -X POST https://<site>/api/v1/sessions -H "authorization: Bearer <token>" \
  -H 'content-type: application/json' \
  -d '{"level":"APM","industry":"cross-industry","focus_area":"product-sense"}'
```

## Housekeeping

- Evaluation data is deleted 30 days after it is created, purged on every evaluation read. A scheduled
  job running `npm run db:purge` is the belt-and-braces path.
- The function is given a 60 second limit in the Netlify function settings if the plan allows it, because
  an evaluation call waits for the strong model. If it does not, run the evaluation on a queue and let
  the client poll `GET /sessions/:id/evaluation`.

## What is not done yet

Nothing has been deployed. The configuration, the schema and the adapter exist and are tested; the
Netlify site and the Neon project are account actions.

_Last verified: 2026-12-14 against branch `backend-service`. Owner: Saadurya._
