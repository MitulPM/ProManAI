# Start here

Read this page, then the pages it points to. It tells you what exists today and what state the work is
in, so nothing surprises you.

## Read in this order

1. [README.md](../README.md) - what is here, and the map of this folder.
2. [architecture/overview.md](../architecture/overview.md) - how the system fits together, and the
   intended architecture next to what is built.
3. [stack.md](../stack.md) - the technologies, versions and platforms.
4. [roadmap.md](../roadmap.md) - what is done, what is next, what is undecided.

Then, depending on why you are here:

- To run it: [how-to/run-locally.md](../how-to/run-locally.md).
- To call the deployed service: [how-to/deploy.md](../how-to/deploy.md#the-deployment-that-exists).
- To build the UI against it: [frontend-guide.md](../frontend-guide.md).
- To take the work over: [backend-handover.md](../backend-handover.md).
- To change the questions: [how-to/edit-questions.md](../how-to/edit-questions.md).

## State of the work

- The backend service is **built and deployed** as a Vercel branch preview:
  `https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1`. It runs from commit
  `36d2a2d` on branch `Features`, which carries the same code as `backend-service`. It is a preview, not
  production: nothing has been promoted, and `main` does not have this work.
- **One interview was run end to end against that deployment on 2026-12-16**: identity, start, TURN_END,
  end, evaluation, report, plan and progress. The results are in
  [how-to/deploy.md](../how-to/deploy.md#the-deployment-that-exists).
- It serves **769 questions from the team's Google Sheet**, folded into five focus areas, read in 383 ms
  on that check. If the sheet is unreachable it serves 30 questions kept in the repo instead, and says so
  on `/api/v1/health`.
- **44 tests pass** (22 API tests, 9 question-bank tests, 13 storage tests). They need no network and no keys.
- **The deployed service keeps its data in Postgres** (`store: postgres` on `/api/v1/health`), the Neon
  database from decision 0008. Locally the default is an in-memory store.
- **Everything model-shaped is stubbed by default**: speech to text, the per-turn decision, the voice,
  and the evaluator. Each has a real adapter behind one environment variable. A stub says it is a stub
  in its own response, and `/api/v1/health` lists which are live. On the deployment all four are stubs.
- **No sign-in in this build.** A caller gets an anonymous token from `POST /api/v1/identity`. The
  identity seam is kept so accounts can be added without rewriting the engine.
- **Interview audio is off.** `RETAIN_AUDIO` is false, so only timings are kept. The MEGA driver behind
  `STORAGE_DRIVER` is written and was proven against the live account on 2026-12-15, but the deployment
  has no MEGA session set, so its storage driver is `memory` and would not survive an invocation.
- **Open decisions** are listed in [decisions/README.md](../decisions/README.md) and
  [roadmap.md](../roadmap.md). Do not build on an assumption where a decision is open.

## The five minute version

A candidate opens the app, picks a level (Associate PM or PM), an industry and a focus area, and starts
a 20-minute spoken interview. The server picks the first question from the bank, the browser speaks it,
the candidate answers, and on silence the browser sends one TURN_END event. The server stores the turn,
decides whether to follow up or move on, and sends the next question. When the interview ends, the
transcript goes to a stronger model for scoring, the report comes back through the guard, and the gaps
in it feed a dated learning plan.

The server owns the clock, the question order, the follow-up quota and the scores. The client displays.

## What to check first when something looks wrong

`GET /api/v1/health`. It answers with the store in use, the four model providers and whether each is
real, the rules in force, how many questions are loaded, and which source they came from. Most
"it is behaving oddly" reports end there.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`, and against the deployed service. Owner: Saadurya._
