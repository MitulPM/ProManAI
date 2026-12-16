# The prototype front end, and where the real UI plugs in

The prototype is a frontend-only React app whose backend is a mock that runs in the page. It exists to
review the product idea. The real UI will be rebuilt by a designer, so this page describes what is there
and what the new UI has to connect to, not a layout to copy.

## What is in the repo

| Piece | Where | What it is |
|---|---|---|
| Pages | `src/pages/` | Landing, Home, Dashboard, History, Report, Settings, Setup, Live |
| Pillar pages | `src/options/` | Daily practice, interview experiences, peer mocks, roadmap, AI tools |
| Routes | `src/App.tsx` | The route table: [../reference/routes.md](../reference/routes.md) |
| API client | `src/api.ts` | A thin client with a bearer token, a typed error, and draft storage in localStorage |
| Mock backend | `src/mockServer.ts` -> `server/app.js` | The same core that runs under Node, running in the page with localStorage |
| Voice | `src/voice.ts` | Browser speech synthesis and speech recognition |

## What the mock does that the service also does

The prototype's mock API already has the shape the service implements: an interview engine with start,
status, answer, next question, skip, end and draft; feedback with a status of pending, ready or failed;
sessions listed with a score; and the same error codes. That is why the service's route names and error
codes will look familiar: they were kept deliberately so a UI built against the mock is close to a UI
built against the service.

## What changes when the UI talks to the service

| Prototype | Service |
|---|---|
| Identity is a demo user, entered with one button | `POST /api/v1/identity` returns a token; keep it and send it as a bearer token |
| The mock lives in the page, so data is per browser | Data is on the server, per token. Two devices with the same token see the same interviews |
| Questions come from a scripted pool in the repo | Questions come from the Google Sheet, 769 of them, by focus area, difficulty and industry |
| Feedback is generated in the page from fixed rules | Evaluation is a server call that runs after the interview, with retries and a guard |
| The timer is display-only and the mock charges it | The server owns the clock; poll heartbeat so it stays honest |
| No evaluation waiting state to speak of | `POST /evaluation` is where the waiting state belongs |
| No plan persistence | Plans are stored, and progress can be ticked off item by item |

## What the new UI has to build

The screen flow the team settled is unchanged by the backend: Login (now identity), Home, interview
setup, the live interview, the report, daily practice, the plan, the dashboard, history, settings.

The work that is genuinely new is the voice loop: capture with voice activity detection, send TURN_END
on the silence threshold, speak the next question, and show a state for each of those. The guide for that
is [../frontend-guide.md](../frontend-guide.md).

## What the prototype keeps

The prototype stays as it is on its branch, with its mock. Nothing in this build changes `src/` or
`server/`. The service imports `server/guard.js` and `server/prompts.js` so the guard rules are shared,
which is the only coupling between the two.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
