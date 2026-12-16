# ProManAI backend docs

What the backend is, how it works, how to run it, what was decided and what is still open. Written so
someone who has never seen ProManAI can pick this up without asking anyone.

## What exists

Three things, kept separate:

1. **The concept prototype** - a frontend-only React app with a mock backend, in this repo. It exists
   to review the product idea. Its pages, routes and sample data are described in
   [architecture/frontend.md](architecture/frontend.md).
2. **The backend service** - a real REST service with sessions, turns, turn detection, evaluation,
   reports and learning plans, in `backend/`. It runs locally with no database and no API keys, and each
   model swaps to a real provider with one environment variable.
3. **The deployed service** - the same backend as a Vercel branch preview, with its data in Neon
   Postgres and its questions from the team's Google Sheet:
   `https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1`. It is a preview of
   branch `Features` at commit `36d2a2d`, not production. What it reports about itself, and the
   interview run through it on 2026-12-16, is in
   [how-to/deploy.md](how-to/deploy.md#the-deployment-that-exists).

The product is organised around three pillars: Practice (the AI interview), Experiences (real interview
experiences and peer mocks) and Learn (roadmap, resources, AI tools). This build covers Practice. The
other two are out of scope for it: [product/scope.md](product/scope.md).

## Map

**Onboarding**
- [onboarding/start-here.md](onboarding/start-here.md) - what to read first, and the state of the work in one page

**Architecture (explanation)**
- [architecture/overview.md](architecture/overview.md) - the whole system on one page, with the intended
  architecture drawn on the 1 December call beside what is built today
- [architecture/session-engine.md](architecture/session-engine.md) - the clock, question order, quotas, turns, endings
- [architecture/evaluation-and-guard.md](architecture/evaluation-and-guard.md) - the evaluation pipeline and the guard around it
- [architecture/question-libraries.md](architecture/question-libraries.md) - the question bank in Google Sheets, and the fallback
- [architecture/frontend.md](architecture/frontend.md) - the prototype front end and where the real UI plugs in

**Product**
- [product/scope.md](product/scope.md) - what this build does and does not cover
- [product/personas-jtbd.md](product/personas-jtbd.md) - personas and jobs to be done (prototype work)
- [product/dropped-ideas.md](product/dropped-ideas.md) - settled calls, so they are not re-litigated

**Decisions** - [decisions/README.md](decisions/README.md): one record per decision, including the ones still open

**How-to guides (tasks)**
- [how-to/run-locally.md](how-to/run-locally.md) - run the service and the tests on your machine
- [how-to/deploy.md](how-to/deploy.md) - Vercel, Neon, and the two environment variables that matter
- [how-to/edit-questions.md](how-to/edit-questions.md) - add or change a question in the bank
- [how-to/connect-the-frontend.md](how-to/connect-the-frontend.md) - point the UI at the service
- [how-to/mega-storage.md](how-to/mega-storage.md) - the MEGA account behind interview audio: what exists, how to set it up again, what is still open

**Reference (look-ups)**
- [backend-rest.md](backend-rest.md) - every endpoint, request and response
- [reference/errors.md](reference/errors.md) - error codes and what to do with each
- [reference/environment.md](reference/environment.md) - every environment variable, its default and what it changes
- [reference/routes.md](reference/routes.md) - the prototype's client routes

**Cross-cutting**
- [stack.md](stack.md) - every technology with its exact version, the platforms, where each kind of data sits
- [backend-handover.md](backend-handover.md) - the handover document for the team
- [frontend-guide.md](frontend-guide.md) - the guide for whoever builds the UI
- [roadmap.md](roadmap.md) - what is done, what is next, what is undecided

## Where each kind of truth lives

| Question | Answer lives in |
|---|---|
| What was actually built and tested, per session? | `BUILDLOG.md` in the repo |
| What work is planned? | Jira, project SCRUM, board 1 |
| Why is the system shaped this way? | [decisions/](decisions/) here |
| What does the API accept and return? | [backend-rest.md](backend-rest.md) |
| What questions does an interview ask? | The Google Sheet, described in [architecture/question-libraries.md](architecture/question-libraries.md) |
| Which versions and platforms are in use? | [stack.md](stack.md) |

## Conventions in this folder

- Plain ASCII only (use `-` and `->`, no smart quotes).
- One topic per page. Link instead of repeating.
- Every command, route and number about the backend is checked against the code at commit `36d2a2d` on
  branch `Features` (the same code as `backend-service`) and against the deployed preview. Anything that
  could not be checked is marked `(unverified)`.
- No user data and no secrets live in the repo. `.env` is ignored; `.env.example` holds names only.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
