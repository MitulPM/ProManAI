# Start here

Read this page, then the pages it points to. It tells you what exists today and what state the work is
in, so nothing surprises you.

## Read in this order

1. [README.md](../README.md) - what is here, and the map of this folder.
2. [architecture/overview.md](../architecture/overview.md) - how the system fits together.
3. [stack.md](../stack.md) - the technologies, versions and platforms.
4. [roadmap.md](../roadmap.md) - what is done, what is next, what is undecided.

Then, depending on why you are here:

- To run it: [how-to/run-locally.md](../how-to/run-locally.md).
- To deploy it: [how-to/deploy.md](../how-to/deploy.md).
- To build the UI against it: [frontend-guide.md](../frontend-guide.md).
- To take the work over: [backend-handover.md](../backend-handover.md).
- To change the questions: [how-to/edit-questions.md](../how-to/edit-questions.md).

## State of the work

- The backend service is **built and running locally**, on branch `backend-service`. It is not pushed
  to GitHub and not deployed.
- It serves **769 questions from the team's Google Sheet**, folded into five focus areas. If the sheet
  is unreachable it serves 30 questions kept in the repo instead, and says so on `/api/v1/health`.
- **44 tests pass** (22 API tests, 9 question-bank tests, 13 storage tests). They need no network and no keys.
- **Everything model-shaped is stubbed by default**: speech to text, the per-turn decision, the voice,
  and the evaluator. Each has a real adapter behind one environment variable. A stub says it is a stub
  in its own response, and `/api/v1/health` lists which are live.
- **Nothing is deployed**, because that needs the Vercel project's environment and a Neon database. Both
  are account actions: [how-to/deploy.md](../how-to/deploy.md).
- **No sign-in in this build.** A caller gets an anonymous token from `POST /api/v1/identity`. The
  identity seam is kept so accounts can be added without rewriting the engine.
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

_Last verified: 2026-12-14 against branch `backend-service`. Owner: Saadurya._
