# Point the UI at the service

The UI is being rebuilt, so this page is the short version: what to change, and in what order. The full
walkthrough is [../frontend-guide.md](../frontend-guide.md).

## The one switch

`src/api.ts` decides where requests go: an in-page mock for static builds, or a server when
`VITE_API=server`. It then calls `/api/...` on its own origin, so the only thing to arrange is that
`/api` reaches the backend.

The proxy is already in the repo:

```
# The Vite dev proxy sends /api to localhost:8787, so run the backend there
PORT=8787 npm run api:backend
npm run dev
```

The proxy target is in `vite.config.ts` if you would rather point it at another port. For a new client,
the two things that matter are the base path (`/api/v1`) and the bearer token.

To point a client at the deployed service instead of a local one, use
`https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1`. It is a branch preview
with the Postgres store and the sheet, not production: [deploy.md](deploy.md#the-deployment-that-exists).

## The four calls that make an interview

```
POST /api/v1/identity                          once per browser, keep the token
POST /api/v1/sessions                          { level, industry, focus_area }
POST /api/v1/sessions/:id/turns/end            on the silence threshold
POST /api/v1/sessions/:id/end                  then POST /api/v1/sessions/:id/evaluation
```

Everything else is supporting: heartbeat, draft, skip, resume, report, plan, progress.

## What is different from the mock

| Mock | Service |
|---|---|
| `POST /interview-engine` with an `action` field | Separate routes per operation |
| Demo user | A token from `POST /identity` |
| Feedback generated in the page | Evaluation is a server call with retries |
| Questions from a scripted pool | Questions from the sheet, by focus area, difficulty and industry |
| Timer display only | Server-owned clock; poll heartbeat |

The error codes were kept deliberately close to the mock's, so most error handling carries over.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
