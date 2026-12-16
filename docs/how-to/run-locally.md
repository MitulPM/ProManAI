# Run it locally

Node 20 or newer. Nothing else is required: no database, no API keys.

```
npm install            # once, for the repo's dependencies
npm run api:backend    # http://localhost:8788/api/v1
npm run test:backend   # 44 tests, no network, no keys
```

`npm run api:backend` starts the backend on its own. `npm run dev:backend` starts it next to the Vite dev
server if you are also working on the UI.

A deployed copy already exists, with Postgres and the sheet: see
[deploy.md](deploy.md#the-deployment-that-exists). Running locally is for changes, not for a first look.

## First calls

```
curl -s -X POST http://localhost:8788/api/v1/identity
# {"user_id":"u-...","token":"pm_...","kind":"anonymous",...}

export TOKEN=pm_...      # the token from above

curl -s http://localhost:8788/api/v1/health | jq '.store, .question_source.kind, .models'

curl -s -X POST http://localhost:8788/api/v1/sessions \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"level":"PM","industry":"fintech-and-payments","focus_area":"metrics"}' | jq '.question'
```

`/health` answers three things worth checking first: which store is in use, which question source is
being served (`sheet` or `markdown-fallback`), and which model providers are real.

## Keeping data between restarts

The default store is in memory, so restarting the server loses the data. To keep it:

```
DATA_FILE=backend/.data/local.json npm run api:backend
```

That writes a JSON snapshot after every change. It is for one process on one machine. For anything more,
use Postgres: [deploy.md](deploy.md).

## Running against the sheet, or without it

By default the service reads the question bank from the Google Sheet and falls back to the repo files if
it cannot reach it. To force one or the other:

```
QUESTIONS_SOURCE=sheet     npm run api:backend   # fail loudly-ish: falls back, and says why on /health
QUESTIONS_SOURCE=markdown  npm run api:backend   # never touch the network
```

The tests always use `markdown`, so a test run never depends on Google being up.

## Where things go wrong

| Symptom | Cause |
|---|---|
| `EADDRINUSE` on 8788 | Something else is on the port; `PORT=8789 npm run api:backend` |
| `/health` says `markdown-fallback` | The sheet is not reachable or not link-readable; `question_source.error` says which |
| `identity_required` | No `Authorization: Bearer <token>` header, or a token from a different server run |
| `429 rate_limited` | More than 60 session calls in a minute for one token |
| `npm run db:migrate` says `DATABASE_URL is not set` | Expected: it only runs against a real database |

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
