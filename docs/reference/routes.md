# Client routes

The prototype's routes, as they exist in `src/App.tsx`. The new UI will be rebuilt by a designer, so this
is a record of the flow that was agreed, not a specification to copy.

| Path | Screen | Access |
|---|---|---|
| `/` | Landing page with a single Login button | public |
| `/home` | Home: the interview-first opening page | signed in |
| `/dashboard` | Dashboard: past sessions, storage, learning progress, daily practice | signed in |
| `/daily` | Daily practice, first step: interview experiences | signed in |
| `/daily/plan` | Daily practice: learning plan | signed in |
| `/daily/topics` | Daily practice: topics | signed in |
| `/daily/peer` | Daily practice: peer to peer | signed in |
| `/history` | Interview history | signed in |
| `/history/:id` | Report for one interview | signed in |
| `/settings` | Settings, including prototype tools | signed in |
| `/experiences` | Interview experiences library | signed in |
| `/peer-mocks` | Peer mock interviews | signed in |
| `/roadmap` | Learning roadmap, resources and PM AI tools | signed in |
| `/interview/setup` | Setup: level, industry, focus, microphone, confirm | verified |
| `/interview/live` | The live interview | verified |
| anything else | Redirects to `/` | - |

## The flow the team settled

1. One entry point. In the prototype it is a single Login button; against the real backend it is one call
   to `POST /api/v1/identity`.
2. Home. The interview starts from here.
3. Setup, then the live interview, then the report.
4. From the report: continue to daily practice, or the dashboard.
5. Daily practice is its own flow: experiences, then the plan built from the last interview, then peer
   practice. The dashboard is separate from it.

## What changes with the real backend

- Every screen that showed sample data now reads from the API.
- Setup reads `GET /api/v1/libraries` instead of a hard-coded list.
- The live screen speaks what `next_question` returns and sends TURN_END.
- The report screen waits on `POST /api/v1/sessions/:id/evaluation`.
- History reads `GET /api/v1/sessions`.
- The dashboard reads `GET /api/v1/progress`.

_Last verified: 2026-12-14 against `src/App.tsx` on branch `three-pillar-rework`. Owner: Saadurya._
