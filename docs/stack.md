# Stack, platforms and storage

Every technology in the ProManAI build, its exact version, what it is used for and where it runs.
Then the platforms, then exactly where each kind of data sits, then what is deliberately not there.

One rule for this page: a version is written here only if it was read from the code or the
provider's own documentation on 2026-12-14. Anything that could not be checked says so.

## The shape of it

```
  Browser                                    Server                         Data
  -------                                    ------                         ----
  React 19 SPA (Vite build)                  Node 20+ function              Postgres (Neon)
    pages, setup, live, report                 router (no framework)          users, tokens
    Web Speech API: voice out, STT in          session engine                 sessions, turns
    Silero VAD (target design, not built)      question library               evaluations (30 day)
    localStorage: token, drafts                output guard                   plans
                                               evaluation pipeline
                                                     |
                                                     v
                                               model providers
                                               ASR / small LLM / TTS / evaluator
                                               (stub by default, no key needed)
                                                     |
                                                     v
                                               object storage
                                               interview audio: MEGA free plan
                                               (only when RETAIN_AUDIO=true)
```

The backend has no framework and no runtime dependency by default. It is `node:http` on the server,
one function on the host, and the same router in tests. Two dependencies are optional and loaded only when used:
`pg` for `STORE=postgres`, and `megajs` for `STORAGE_DRIVER=mega`.

## Application stack

| Technology | Exact version | What it is used for | Where it runs |
|---|---|---|---|
| React | 19.3.0 | The whole UI | Browser |
| React DOM | 19.3.0 | Rendering | Browser |
| React Router | 7.18.4 | Client-side routes (`/home`, `/dashboard`, `/interview/live`, ...) | Browser |
| TypeScript | 7.0.2 | Types for the front end | Build time |
| Vite | 8.3.3 | Dev server and production build | Build, then static files |
| @vitejs/plugin-react | 6.1.2 | React support in Vite | Build |
| @types/react, @types/react-dom | 19.3.0 each | Type packages | Build time |
| @fontsource-variable/bricolage-grotesque | 5.3.0 | Display font, self-hosted | Browser |
| @fontsource-variable/hanken-grotesk | 5.3.0 | Body font, self-hosted | Browser |
| concurrently | 10.0.5 | Runs the API and the Vite dev server together | Local development |
| Node.js | 22.24.0 (tested on; needs 20 or newer) | Runs the backend | Server / function runtime |
| npm | 10.9.9 | Install and scripts | Build time |
| `node:http`, `node:crypto` | Built into Node 22 | The server, ids, token hashing | Server |
| pg (node-postgres) | 8.23.1 | Postgres client, loaded only for `STORE=postgres` | Server |
| megajs | 1.3.10 | MEGA client, loaded only for `STORAGE_DRIVER=mega` | Server |
| Postgres | Chosen by Neon; the version is not exposed by the API | Stores users, sessions, turns, evaluations, plans | Neon, live in the preview |
| MEGA | Free plan: 20 GB | Interview audio, only when `RETAIN_AUDIO=true` | MEGA |
| Web Speech API | Built into the browser, version follows the browser | Prototype voice: speech synthesis and speech to text | Browser |
| localStorage | Built into the browser | Bearer token, answer drafts | Browser |

Designed on the 1 December call and not built yet: **Silero VAD** running in the browser through
**ONNX Runtime Web** for turn detection. Until it exists the client sends TURN_END from whatever
silence detection it has; the backend accepts it either way.

## Model providers

All four default to a stub, so the service runs with no keys. Each one swaps with one environment
variable, and `GET /api/v1/health` reports which are live.

| Slot | Default model | Provider and endpoint | What it does |
|---|---|---|---|
| Speech to text | `qwen3-asr-flash` (Qwen3-ASR-Flash) | DashScope OpenAI-compatible transcription endpoint | Turns a recorded answer into text |
| Per-turn decision | `qwen-flash` | DashScope OpenAI-compatible chat, `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | Follow-up or next question |
| Interviewer voice | no model pinned | Any OpenAI-compatible `/audio/speech` | Speaks the question |
| Evaluation | `claude-sonnet-5-5` | Anthropic Messages API, `anthropic-version: 2026-10-21` | Scores the finished interview against the rubric |

Model ids were checked against the providers' own pages on 2026-12-14: the Anthropic models overview,
the Model Studio base URL and text generation pages, and the Qwen3-ASR-Flash model page. A model id is
still the account's business: if a key does not have access to one, set the variable to one it does.

## Platforms

| Platform | What it is used for | Where it is configured | State |
|---|---|---|---|
| Vercel | Hosting the SPA and running the backend as a serverless function | `vercel.json`, `api/[...path].js`; `/api/` is kept out of the SPA rewrite and the function gets 60 seconds | Deployed: a branch preview of `Features` at commit `36d2a2d`, running the Postgres store. Not promoted to production |
| Neon | Postgres database | `DATABASE_URL`, `STORE=postgres`, `npm run db:migrate` | Provisioned and in use by the preview: `/api/v1/health` reports `store: postgres`, and records survive between invocations |
| GitHub | Code, branches, review | `github.com/saadurya/PromanaiPrototype`, branch `backend-service` | Pushed to `backend-service`; `main` untouched, no pull request |
| MEGA | Free object storage for interview audio | `STORAGE_DRIVER=mega`, `MEGA_SESSION`, `MEGA_FOLDER`; the login is in the team vault | Account live since 2026-12-15 (`mysticviolet2026@gmail.com`, free plan, 21 GB). Driver tested against the real account: put, read back with a matching SHA-256, list, delete. MEGA's developer approval drafted, not yet sent |
| Google Sheets | The question bank of record | `PM_Interview_Question_Bank_2026` | Read by people, not by the service (see below) |
| Google Drive | Team docs, call recordings, the docs pack | The shared team folder | Used by people |
| Jira | Work tracking | `mitulkumarpm.atlassian.net`, project SCRUM, board 1 | Used by the team |

Vercel is the one host for the backend: one deployment path, one set of environment variables. The
deployed function needs `DATABASE_URL` and `STORE=postgres`, because an in-memory store does not survive
between invocations. There is no other host.

## Storage: what data sits where

| Data | Where it sits | Retention and access |
|---|---|---|
| Question bank the service serves | Google Sheet `PM_Interview_Question_Bank_2026`, tab `QUESTION BANK`: 769 prompts, 15 competencies, with ID, competency, priority, difficulty, question, subskill, context, industry, evidence and source columns. Read over the Sheet's CSV endpoint at startup and held in memory | The team edits the sheet. The sheet stays readable by link, which is what lets the service read it |
| Question fallback | `backend/questions/*.md` plus `_meta.json` in the repo: 30 questions, 5 focus areas, 3 difficulties | Versioned in git. Served only when the sheet cannot be read, and reported as such |
| Identity | Postgres `users` and `tokens` tables. The bearer token is stored only as a SHA-256 hash | Kept until the account is deleted |
| Interview sessions and turns | Postgres `sessions` and `turns`, the full record in `data jsonb` | Kept until the candidate deletes the interview |
| Evaluations and reports | Postgres `evaluations`, `data jsonb`, with a `delete_after` date | Deleted 30 days after creation, purged on read and by `npm run db:purge` |
| Audio metadata | Postgres `audio_segments`: turn, start and end milliseconds, byte count, MIME type, and the storage key when bytes were kept | `delete_after` 30 days, purged on read and by `npm run db:purge` |
| Audio bytes | Object storage, one file per segment: MEGA with `STORAGE_DRIVER=mega` (20 GB free), a local directory, or any S3-compatible bucket. Written only when `RETAIN_AUDIO=true`, which is off. The preview has no MEGA session set, so its driver is `memory` and nothing durable | Deleted with its record at `delete_after`. Read back only through the API, for the owner: no public link is created |
| Learning plans and progress | Postgres `plans`, `data jsonb` | Kept until deleted |
| Token and answer drafts in the browser | `localStorage` on the candidate's device | Cleared on sign-out or by the browser |
| Supabase | Nothing. No table, no project, no key | Not used at all |

Nothing in the repo holds user data or secrets: `.env` is gitignored, `.env.example` holds names only.

### How the question bank is read

The service reads the Sheet itself, through the CSV endpoint Google publishes for a link-readable
spreadsheet, so there is no copy in the repo and no import step to forget. No credentials are involved:
nothing is stored in the repo, and the sheet stays the single place the team edits.

- One fetch per cold start, 383 ms to 854 ms and about 230 KB, then held in memory for the life of the instance.
- The header row is found by name, so column order can change.
- A competency that is not in the map is filed under Product Sense and reported on `/api/v1/health`
  rather than dropped.
- If the sheet is unreachable, times out after 6 seconds or answers with an error, the 30 repo questions
  serve instead and `/api/v1/health` says `markdown-fallback` with the reason.

The full mapping is in [architecture/question-libraries.md](architecture/question-libraries.md).

## Deliberately absent, and why

| Not in this build | Why |
|---|---|
| Sign-in and accounts | The login decision is still open. This build follows its own recommendation, option 3: public now, accounts later. The identity seam exists so accounts can be added without rewriting the engine |
| Raw voice retention | Voice retention, consent and deletion are open (brief 13.6). Storing candidate audio before that is settled would be the wrong default, so only timing metadata is kept. The object store exists for when that decision lands; `RETAIN_AUDIO` turns it on |
| Supabase | The team set it aside over an unresolved safety concern. Storage is Neon Postgres, and the decision record says so |
| Real model calls | No keys in this environment. Four stubs keep the service end to end and make the swap a one-line change |
| A copy of the question bank in the repo | The sheet is read directly, so there is one place to edit and nothing to re-import |
| A second hosting path | Vercel is the host; a second adapter would only add a way for the two to disagree |
| A background queue | Evaluation runs inside the request. That is why the Vercel function is given a 60 second `maxDuration`; a queue is the next step if evaluation gets slower |
| A shared rate limiter | The limiter is in process, so it is per instance. Multi-instance deployments should move it into Postgres or Redis |
| Email, analytics, third-party trackers | Nothing in the product needs them yet, and none of them belong in a first build |
| Terms of Service and Privacy Policy | Required before real candidates use it (brief 13.6), not written |

## How these versions were checked

- Front end versions: `package-lock.json` (lockfile version 3) in the repo, read 2026-12-14.
- What the deployed service reports about itself: `GET /api/v1/health`, read 2026-12-16.
- Node and npm: the machine this was built and tested on, `node --version`, `npm --version`.
- Model ids: the providers' own documentation, read 2026-12-14.
- Postgres version: not checked. Neon chooses it and the API does not report it.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
