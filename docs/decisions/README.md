# Decision records

One page per decision, in the style of architecture decision records: status, context, decision,
consequences, date. Open decisions are listed here too, with the default this build uses and who owns
the decision. Do not build on an assumption where a decision is open.

## Decided in this build

| # | Decision | Status |
|---|---|---|
| [0007](0007-hosting-vercel.md) | Hosting: Vercel, with the backend as a serverless function | Decided 2026-12-14 |
| [0008](0008-storage-neon-postgres.md) | Storage: Neon Postgres, no Supabase | Decided 2026-12-14 |
| [0009](0009-question-bank-source.md) | Questions: the Google Sheet is the source, repo files are the fallback | Decided 2026-12-14 |
| [0010](0010-no-sign-in.md) | No sign-in in this build, identity seam kept | Decided 2026-12-14 |
| [0011](0011-object-storage-free-cloud.md) | Interview audio on free cloud storage: MEGA | Decided 2026-12-15 |

## Carried over from the prototype

| # | Decision | Status |
|---|---|---|
| 0001 | Three-pillar direction | Decided 2026-10-10, finalised 2026-11-13 |
| 0002 | Interview-first homepage | Decided for this version, 2026-11-16 |
| 0003 | Jira board flow: Idea, MVP Plan, Building, Testing, Done | Decided 2026-11-18 |
| 0004 | Login: is it needed at all | **Open** - see [../login-decision.md](../login-decision.md) |
| 0005 | Storage: options compared | Settled for this build: Neon, see 0008 |
| 0006 | Voice interview design, from the 1 December call | Decided 2026-12-01 |

## Still open, with the default in use and an owner

| Decision | Default in this build | Where it is set | Owner |
|---|---|---|---|
| Login, and what an account means | Anonymous token, no sign-in | `backend/src/identity.js` | Team, with 0004 |
| Rubric: criteria, scale, weights, how the five skill areas map to question types | Five competencies per focus area, 1-5 in half steps, equal weights, overall is the mean | `backend/src/ai/evaluator.js`, `backend/questions/_meta.json` | Team |
| Evaluator model, and who pays for it | Stub; `claude-sonnet-5-5` when a key is present | `EVALUATOR_PROVIDER`, `EVALUATOR_MODEL` | Team |
| Raw voice retention, consent and deletion | Metadata only, never the bytes. With `RETAIN_AUDIO=true` the bytes go to the object store, MEGA by default | `RETAIN_AUDIO`, `STORAGE_DRIVER` | Team |
| Silence thresholds per question type and difficulty | Not in the backend at all; the client decides when a turn ended | Client | Lead and Ajit, per the 1 December call |
| Partial report for an early end or a lost connection | Scored on whatever was submitted; zero answers means no report | `backend/src/evaluation.js` | Team |
| Setup choices to difficulty | APM easy, PM medium, nearest available if the bank has none | `backend/questions/_meta.json` | Team |

_Last verified: 2026-12-15. Owner: Saadurya._
