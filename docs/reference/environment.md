# Environment variables

Every variable has a working default. The service runs with none of them set.

## Interview rules

| Variable | Default | What it changes |
|---|---|---|
| `INTERVIEW_MINUTES` | 20 | Length of an interview |
| `MAX_FOLLOW_UPS` | 5 | Follow-ups allowed in a whole session |
| `MAX_SKIPS` | 2 | Skips allowed in an interview |
| `MAX_ANSWER_CHARS` | 4000 | Longest accepted answer |
| `MAX_SESSION_BYTES` | 200000 | Content cap for one interview |
| `MAX_GAP_MS` | 30000 | Most time one call can charge |
| `DROP_AFTER_MS` | 120000 | A gap this long ends the interview as dropped |
| `EVALUATION_MAX_ATTEMPTS` | 5 | Evaluation attempts per interview |
| `EVALUATION_RETENTION_DAYS` | 30 | How long evaluation data is kept |
| `RATE_ENGINE` | 60 | Session calls per token per minute |
| `RATE_DRAFT` | 40 | Draft saves per token per minute |
| `RATE_EVALUATION` | 6 | Evaluation calls per token per minute |
| `RATE_IDENTITY` | 10 | New identities per address per minute |

## Question bank

| Variable | Default | What it changes |
|---|---|---|
| `QUESTIONS_SOURCE` | `auto` | `auto` reads the sheet and falls back; `sheet` same; `markdown` never touches the network |
| `QUESTIONS_SHEET_ID` | the team's spreadsheet id | Which spreadsheet |
| `QUESTIONS_SHEET_NAME` | `QUESTION BANK` | Which tab |
| `QUESTIONS_SHEET_URL` | built from the two above | A full CSV URL, to override both |
| `QUESTIONS_SHEET_TIMEOUT_MS` | 6000 | How long to wait before falling back |

## Storage

| Variable | Default | What it changes |
|---|---|---|
| `STORE` | `memory`, or `postgres` when `DATABASE_URL` is set | Which store |
| `DATABASE_URL` | none | Neon or any Postgres connection string |
| `DATA_FILE` | none | With the memory store, writes a JSON snapshot so data survives a restart |

## Models

Each slot has four variables: `PROVIDER`, `API_KEY`, `BASE_URL`, `MODEL`. The provider is `stub` unless
set, and a stub needs no key.

| Slot | Variables | Stub behaviour | Real default |
|---|---|---|---|
| Speech to text | `ASR_PROVIDER`, `ASR_API_KEY`, `ASR_BASE_URL`, `ASR_MODEL` | A synthetic answer per focus area, marked `synthetic: true` | `qwen3-asr-flash` |
| Per-turn decision | `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Rules: short or vague answer plus quota left means follow up | `qwen-flash` on DashScope compatible mode |
| Interviewer voice | `TTS_PROVIDER`, `TTS_API_KEY`, `TTS_BASE_URL`, `TTS_MODEL`, `TTS_VOICE` | Text and an estimated duration, no audio | any OpenAI-compatible `/audio/speech` |
| Evaluation | `EVALUATOR_PROVIDER`, `EVALUATOR_API_KEY`, `EVALUATOR_BASE_URL`, `EVALUATOR_MODEL`, `EVALUATOR_API_VERSION` | A heuristic scorer over answer length and keyword hits | `claude-sonnet-5-5`, `anthropic-version: 2026-10-21` |

## Everything else

| Variable | Default | What it changes |
|---|---|---|
| `RETAIN_AUDIO` | `false` | When true, audio bytes are stored. Off because retention is an open decision |
| `CORS_ORIGIN` | `*` | Allowed origin for the API |
| `PORT` | 8788 | The local server's port |
| `NODE_ENV` | `development` | `production` hides stack traces from error responses |

`.env.example` in `backend/` lists all of them with the values that work today.

_Last verified: 2026-12-14 against branch `backend-service`. Owner: Saadurya._
