# Backend handover

What the backend is, what it does today, how to run it, and what is left to decide. Written for whoever
picks this up next, with no assumption that they have seen the project before.

## 1. What this is

A REST service for the Practice pillar of ProManAI: a 20-minute spoken mock interview for PM and APM
candidates, a scored report afterwards, and a learning plan built from the report.

It is real code, not a sketch. It runs, it has tests, a front end can complete an interview against it,
and it is deployed as a Vercel branch preview with its data in Neon Postgres:

```
https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1
```

That is a preview of branch `Features` at commit `36d2a2d`, the same code as `backend-service`. Nothing is
promoted to production and `main` does not carry this work. What the deployment reports, and the
interview run through it on 2026-12-16, is in [how-to/deploy.md](how-to/deploy.md#the-deployment-that-exists).

Code: `backend/`. One function entry for the host: `api/[...path].js`. API reference:
[backend-rest.md](backend-rest.md). Technologies and versions: [stack.md](stack.md).

## 2. What it does, in the order it happens

1. **Setup.** The candidate picks a level (APM or PM), an industry and a focus area. The server freezes
   those choices onto the session, picks the first question from the bank, and stores it with its id.
2. **The live interview.** The browser speaks the question, the candidate answers, and on silence the
   browser sends one TURN_END event with the silence duration and the audio timing. The server stores the
   turn, decides whether to follow up or move on, and sends the next question.
3. **Timing.** The server owns the clock: 20 minutes, charged on every call, at most 30 seconds per gap.
   The candidate can end early. A connection that disappears for two minutes ends the interview as
   dropped, and the log is still there when they come back.
4. **Evaluation.** After the end, the ordered transcript goes to a stronger model for a rubric report.
   Everything it returns passes the output guard before anyone sees it.
5. **Report and plan.** The report shows the score per competency with a reason, strengths, gaps and
   suggestions. The gaps plus focus areas never practised become a dated plan, and the plan's progress is
   stored.

## 3. The rules it enforces

| Rule | Value |
|---|---|
| One active interview per user | Refused, never queued |
| Interview length | 20 minutes, server-side clock |
| Clock charge per call | At most 30 seconds |
| Dropped connection | Ends after 2 minutes of silence from the client |
| Follow-ups | 5 per session, plus a per-question allowance |
| Skips | 2 per interview |
| Answer length | 4000 characters |
| Session content | 200 KB |
| Evaluation attempts | 5 per interview |
| Evaluation retention | 30 days, purged on read |
| Rate limits | Per token per minute: 60 session calls, 40 drafts, 6 evaluations, 10 identities |

Every value is an environment variable: [reference/environment.md](reference/environment.md).

## 4. The data it holds

| Entity | Where | Notes |
|---|---|---|
| Identity | `users`, `tokens` | The token is stored only as a SHA-256 hash |
| Session | `sessions` | Level, industry, focus area, difficulty requested and used, status, end reason, clock, quotas |
| Turns | `turns` | One row per interviewer or candidate turn, with the question id, the text, the timing and the silence duration |
| Audio segments | `audio_segments` | Timing, byte count, MIME type, and the storage key when the bytes were kept |
| Audio bytes | Object storage behind `STORAGE_DRIVER`: MEGA (20 GB free), a local directory, or any S3-compatible bucket. Off unless `RETAIN_AUDIO=true` | Read back only through the API, for the owner. Deleted with the record at `delete_after` |
| Evaluation | `evaluations` | Status, attempts, the guarded report, the model, the rubric version, and a delete date |
| Plans | `plans` | Weeks, items, and which items are done |

Question ids and timestamps are on every turn, which is what makes a report traceable back to what was
asked and said. Nothing is stored in Supabase.

## 5. The operations the front end calls

Full request and response detail is in [backend-rest.md](backend-rest.md). The short version:

```
POST   /api/v1/identity                        once per browser
GET    /api/v1/libraries                       setup screen data
POST   /api/v1/sessions                        start
POST   /api/v1/sessions/:id/heartbeat          keep the clock honest
POST   /api/v1/sessions/:id/draft              autosave while speaking
POST   /api/v1/sessions/:id/turns/end          TURN_END, or /answers when typed
POST   /api/v1/sessions/:id/speech             the interviewer's next line
POST   /api/v1/sessions/:id/end                end
POST   /api/v1/sessions/:id/evaluation         the waiting state
GET    /api/v1/sessions/:id/report             report and transcript
POST   /api/v1/plans                           the learning plan
GET    /api/v1/progress                        dashboard
```

## 6. How to run it, and where it runs

```
npm install
npm run api:backend     # http://localhost:8788/api/v1
npm run test:backend    # 44 tests, no network, no keys
```

It runs with no database and no keys. `GET /api/v1/health` says which store is in use, which question
source is being served, and which of the four model providers are real.

Deployment is one page: [how-to/deploy.md](how-to/deploy.md). Vercel plus Neon, two environment
variables, one migration. The deployed preview uses the Postgres store and reads the sheet.

### What is proven, and what is not

| Claim | State |
|---|---|
| The engine's rules | Proven: 44 tests, no network, no keys (run again 2026-12-16) |
| The question bank from the sheet | Proven live on 2026-12-16: 769 questions, 5 focus areas, 10 industries, 383 ms, nothing unmapped |
| The REST surface | Proven against the deployed preview on 2026-12-16, end to end: identity, session, TURN_END, end, evaluation, report, plan, progress, audio, speech |
| Postgres store | Running against the live Neon database in the preview: `store: postgres`, data survives between invocations |
| Object storage on MEGA | Proven live on 2026-12-15: `npm run storage:check` put an object, read it back with a matching SHA-256, listed it and deleted it in the real account. Not configured on the deployment, which runs the `memory` driver |
| S3-compatible storage | Written and tested against a fake bucket. Not run against a live bucket |
| Model providers | Stubs only. No key has been used |
| Deployment | Deployed as a branch preview. Not promoted, `main` untouched |

## 7. What is stubbed, and how to swap it

Every model slot has one interface and two implementations. The stub is the default, and it says so in
its own output, so nobody mistakes a stubbed report for a real one.

| Slot | Stub | Swap with |
|---|---|---|
| Speech to text | A synthetic answer per focus area, marked `synthetic: true` | `ASR_PROVIDER=openai` plus a key and base URL |
| Per-turn decision | Rules: a short or vague answer with quota left means follow up | `LLM_PROVIDER=openai` plus a key |
| Interviewer voice | The text and an estimated duration, no audio | `TTS_PROVIDER=openai` plus a key |
| Evaluation | A transparent heuristic over answer length and keyword hits | `EVALUATOR_PROVIDER=anthropic` plus a key |

Swapping one changes no engine code. `/api/v1/health` then reports `real: true` for that slot.

## 8. What is decided, and what is not

Decided and recorded in [decisions/](decisions/): Vercel for hosting, Neon for storage, the Google Sheet
as the question source, no sign-in in this build.

Still open, with the default in use and an owner, is in [decisions/README.md](decisions/README.md). The
four that matter most:

| Open | Default now | Owner |
|---|---|---|
| The rubric: criteria, scale, weights | Five competencies, 1-5 in half steps, equal weights, overall is the mean | Team |
| Evaluator model, and who pays | Stub; `claude-sonnet-5-5` when a key exists | Team |
| Raw voice retention and consent | Metadata only. With `RETAIN_AUDIO=true` the bytes go to MEGA, and that decision is still open | Team |
| Silence thresholds | Not in the backend; the client decides when a turn ended | Lead and Ajit |

## 9. What is not built

- Accounts, sign-in, and anything that needs two people, like peer mocks.
- The Experiences and Learn pillars.
- Storing candidate audio for real candidates: the storage path exists and is tested, but it is off by
  default until the consent and retention decision lands, and MEGA's developer approval is not yet sent.
  The deployment has no `MEGA_SESSION`, so its storage driver is `memory`.
- Terms of Service and a Privacy Policy.
- A background queue for evaluation. It runs inside the request today, which is why the function needs a
  longer timeout when a real evaluator is in place.

## 10. When something looks wrong

1. `GET /api/v1/health`. Store, question source, models, rules, counts, server time.
2. `npm run test:backend`. If those pass, the engine is doing what it was built to do and the problem is
   configuration or the client.
3. The server logs. Guard rejections are logged with the question id and the reason; a question the guard
   refuses is skipped, not shown.
4. `question_source.kind` is `markdown-fallback`. The sheet could not be read; the error beside it says
   why.

## 11. Changing things safely

| To change | Edit | Then |
|---|---|---|
| A question, or the whole bank | The Google Sheet | Nothing. The next cold start picks it up |
| How a sheet competency maps to a focus area | `backend/questions/_meta.json` | Redeploy |
| A rule: minutes, quotas, retention | The environment variable | Restart |
| The rubric | The evaluator prompt in `backend/src/ai/evaluator.js` and the competency lists in `_meta.json` | Redeploy |
| A model | The provider variables | Restart |
| The schema | `backend/src/store/schema.sql` | Run the migration |

Anything that changes behaviour should come with a test in `backend/test/`. The suite is the contract.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
