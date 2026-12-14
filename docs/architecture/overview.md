# Architecture overview

The whole system on one page: the moving parts, how they talk, and where each behaviour lives.

## Picture

```
  Browser
    React 19 single-page app (Vite build)
      setup -> live interview -> report -> plan -> dashboard
      Web Speech API: speaks the question, captures the answer
      Voice activity detection: decides when a turn ended
         |
         |  JSON over HTTPS, bearer token from POST /api/v1/identity
         v
  Netlify function  (netlify/functions/api.mjs -> backend/src/app.js)
      router, no framework
      session engine        clock, question order, quotas, endings
      question library      Google Sheet over CSV, repo files as fallback
      output guard          every question and every report
      evaluation pipeline   runs after the interview only
         |                          |
         v                          v
  Neon Postgres                model providers
    users, tokens                ASR       speech to text
    sessions, turns              LLM       follow-up or next question
    evaluations (30 day)         TTS       interviewer voice
    plans                        evaluator scoring after the call
```

## The parts

| Part | What it is | Page |
|---|---|---|
| Front end (`src/`) | React 19 and TypeScript, Vite build, React Router 7. Pages for setup, the live interview, the report, the plan and the dashboard | [frontend.md](frontend.md) |
| HTTP entry (`netlify/functions/api.mjs`) | One function that hands every `/api/*` call to the same router the tests use | [../how-to/deploy.md](../how-to/deploy.md) |
| Router (`backend/src/app.js`) | Route table, identity, rate limits, error shape. No framework, no build step | [../backend-rest.md](../backend-rest.md) |
| Session engine (`backend/src/session.js`) | The clock, the question order, follow-ups, skips, endings, resume | [session-engine.md](session-engine.md) |
| Question library (`backend/src/questions/`) | Reads the Google Sheet, falls back to the repo files, picks the next question | [question-libraries.md](question-libraries.md) |
| Output guard (`backend/src/guard.js` -> `server/guard.js`) | The same guard the prototype uses: no prompt leaks, no model answers, no invented quotes, scores recomputed | [evaluation-and-guard.md](evaluation-and-guard.md) |
| Evaluation (`backend/src/evaluation.js`) | The after-the-interview pipeline, retries, retention | [evaluation-and-guard.md](evaluation-and-guard.md) |
| Plans and progress (`backend/src/plan.js`) | The dated plan built from report gaps, and the progress view | [../backend-rest.md](../backend-rest.md) |
| Stores (`backend/src/store/`) | Postgres for production, in-memory for local and tests, one interface | [../stack.md](../stack.md) |
| Models (`backend/src/ai/`) | Four interfaces, each with a working stub and a real adapter | [../stack.md](../stack.md) |

## Ideas that explain most of the code

- **The server owns the interview.** The clock, the question order, the follow-up quota, the skips and
  the scores all live on the server. The client displays and captures; it never decides.
- **Two pipelines.** The live conversation must never wait for scoring. Turn decisions are small and
  fast; evaluation runs once, after the end, on a stronger model.
- **One guard for every AI word.** Even with a stubbed evaluator, every question and report goes through
  the guard, so the code path is the same when a real model is plugged in.
- **Stubs that admit it.** Each stub marks its own output (`provider: "stub"`, `synthetic: true`), and
  `/api/v1/health` lists which providers are real. Nobody should have to guess whether a report came
  from a model or from a rule.
- **One interface per seam.** Store, identity, and each model have one interface and two
  implementations. That is what makes "swap it later" a one-line change instead of a rewrite.

## What this build is not

- Not authenticated. Anonymous identity only, by design for now: [decisions/0010-no-sign-in.md](../decisions/0010-no-sign-in.md).
- Not storing voice. Audio segments are recorded as timings and byte counts, not bytes.
- Not the other two pillars. Experiences and Learn are out of scope: [../product/scope.md](../product/scope.md).
- Not deployed yet. The configuration exists; the accounts do not: [../how-to/deploy.md](../how-to/deploy.md).

_Last verified: 2026-12-14 against branch `backend-service`. Owner: Saadurya._
