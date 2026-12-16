# Architecture overview

The whole system on one page: the parts, how they talk, where each behaviour lives, and the picture the
system was designed from.

## The system as built

```
  Browser
    React 19 single-page app (Vite build)
      setup -> live interview -> report -> plan -> dashboard
      Web Speech API: speaks the question, captures the answer
      Voice activity detection: decides when a turn ended
         |
         |  JSON over HTTPS, bearer token from POST /api/v1/identity
         v
  Vercel function  (api/[...path].js -> backend/src/app.js)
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

The deployed copy of this, and what `/api/v1/health` says about it, is in
[../how-to/deploy.md](../how-to/deploy.md#the-deployment-that-exists).

## The intended architecture, and what is built

![The intended architecture, as drawn for the 1 December 2026 design call](intended-architecture.jpg)

*Figure 1. The intended architecture, drawn by Saadurya for the 1 December 2026 design call. The drawing
is reproduced as drawn. Apart from the words AI, EVALUATION and SPEECH TO TEXT, the boxes carry no
labels, and the numbers beside them are the latency targets discussed on that call.*

### What runs today, against that picture

The drawing is the design the build aims at. It is not a description of what runs today. Read against
the code on 2026-12-16:

| In the drawing | Today |
|---|---|
| The black block with the 3 s label, read as the interview turn loop | **Built.** The session engine on the server: the clock, the question order, follow-ups, skips, endings, resume |
| The green library in the red frame, read as the question bank and the guard | **Built.** 769 questions read from the team's Google Sheet, 30 in the repo as a fallback. The red frame is the output guard: every question and every report passes it |
| The red box on the right, read as the report | **Built.** The scored report after the interview, then the dated plan and the progress view built from it |
| Storage, not drawn | **Built.** Postgres for records. Object storage for interview audio behind one driver, off until the retention decision lands |
| The blue AI box, read as the model that decides the next turn | **Stub.** Fixed rules until a model key is set: a short or vague answer with quota left means follow up |
| SPEECH TO TEXT, the red box under the block | **Stub.** A synthetic transcript per focus area until a model key is set |
| The interviewer's voice, not drawn | **Stub.** The text and an estimated duration; the browser speaks it until a TTS key is set |
| EVALUATION, the arrows on the right | **Stub.** A transparent heuristic over answer length and keyword hits until an evaluator key is set. The pipeline, guard, retries and retention around it are built |
| Streaming audio | **Not built.** Each answer is one request. Nothing is streamed in either direction |
| The timings, 3 s, 2 s and 0.5 ms | **Not measured here.** Silence detection is client-reported: the browser decides the turn ended and sends one TURN_END with the silence it measured. The server records what it is told and does not measure silence itself |

In one line: the shape of the drawing exists end to end, six of its parts are built, four are stubs
until model keys exist, streaming is absent, and the silence boundary belongs to the client.

## The parts

| Part | What it is | Page |
|---|---|---|
| Front end (`src/`) | React 19 and TypeScript, Vite build, React Router 7. Pages for setup, the live interview, the report, the plan and the dashboard | [frontend.md](frontend.md) |
| HTTP entry (`api/[...path].js`) | One serverless function that hands every `/api/*` call to the same router the tests use | [../how-to/deploy.md](../how-to/deploy.md) |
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
- Not storing voice. Audio segments are recorded as timings and byte counts; the bytes are kept only
  when `RETAIN_AUDIO=true`, which is off.
- Not the other two pillars. Experiences and Learn are out of scope: [../product/scope.md](../product/scope.md).
- Not in production. It is deployed as a Vercel branch preview, not promoted, and `main` is untouched:
  [../how-to/deploy.md](../how-to/deploy.md).

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`, and against the deployed service. Owner: Saadurya._
