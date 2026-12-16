# Backend REST reference

The running ProManAI backend: what the front end calls, in what order, and what comes back.
Code: `backend/`. Run it with `npm run api:backend` (port 8788). Full run and deploy steps:
[../backend/README.md](../backend/README.md).

Base path: `/api/v1`. Every response is JSON. Every error is
`{ "error": { "code", "message", "retryable" } }` with an HTTP status.

A deployed copy runs at
`https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1` (a Vercel branch preview
of `Features`, Postgres store, sheet question bank). Everything below was exercised against it on
2026-12-16: [how-to/deploy.md](how-to/deploy.md#the-deployment-that-exists).

## Identity

This build has no sign-in (login decision, option 3: public now, accounts later). Identity still
exists from the first call, so accounts can be added later without touching the engine.

```
POST /api/v1/identity          (no token needed)
201 { "user_id": "u-...", "token": "pm_...", "kind": "anonymous", "created_at": "..." }
```

Store the token. Every other call sends it:

```
Authorization: Bearer pm_...
```

No token, or an unknown one, answers `401 identity_required`. A call without it is never silently
treated as a guest with somebody else's data: each token only ever sees its own interviews.

## Check the service

| Method | Path | Returns |
|---|---|---|
| GET | `/api/v1` | Service name, version, API path |
| GET | `/api/v1/health` | `store`, `storage` (which object store driver, and where), the four model providers and whether each is real or a stub, the rules in force, `question_source` (which bank is being served, how many, and why), `rubric_version`, server time |
| GET | `/api/v1/me` | The caller's `user_id`, `kind` (`anonymous`) and `created_at`. Needs the token |

Read `/health` first when something looks wrong: it says which store and which models are live.

## Setup data

| Method | Path | Returns |
|---|---|---|
| GET | `/api/v1/libraries` | `levels` (APM, PM), `difficulties`, `focus_areas` with their competency lists, `industries` (taken from the question bank), `difficulty_defaults`, `question_counts`, `question_source` |
| GET | `/api/v1/questions?focus_area=&difficulty=&level=&industry=` | Question set with `id`, `text` (industry placeholders filled), `time_limit_s`, `follow_ups_allowed`, `follow_ups` |

Question ids are stable and are what a session and a report refer to. The questions come from the team's
Google Sheet at startup; `backend/questions/*.md` holds the fallback set. Which one is being served is in
`question_source` on both `/health` and `/libraries`. See
[architecture/question-libraries.md](architecture/question-libraries.md).

## The interview

### Start

```
POST /api/v1/sessions
{ "level": "APM", "industry": "fintech-and-payments", "focus_area": "metrics" }

200 {
  "session": { "id": "s-...", "status": "in_progress", "timer_remaining_ms": 1200000,
               "follow_ups_remaining": 5, "skips_remaining": 2, "current_question_id": "PM-0042",
               "current_turn_id": "t-...", "difficulty": "medium", ... },
  "turn":     { "id": "t-...", "turn_no": 1, "role": "interviewer", "question_id": "PM-0042",
                "text": "Revenue fell 8 percent week over week. What do you do first?",
                "category_label": "Metrics & Success Measurement" },
  "question": { "id": "PM-0042", "text": "...", "difficulty": "medium", "time_limit_s": 240,
                "follow_ups_allowed": 2 }
}
```

`level` and `focus_area` are required; `industry` defaults to the first industry in the library;
`difficulty` defaults from the level (`APM` easy, `PM` medium) until the team settles that mapping
(brief 13.5).

`difficulty` is the difficulty actually being asked, and it can differ from what the setup requested: if
the bank has nothing at the requested level for that focus area, the nearest level is used. The requested
value and how it was resolved are kept on the stored session (`difficulty_requested`,
`difficulty_source`), not in the public response, so show `session.difficulty`. The bank has no easy
questions today, so an APM interview runs at medium.

One active interview per user. A second start answers `409 already_running`, never a queue.

### Answer a turn

The client sends what the candidate said. Send `text` if the browser already has a transcript, or
`audio_base64` to have the server transcribe it.

```
POST /api/v1/sessions/:id/answers
{ "question_id": "PM-0042", "text": "I would start by ..." }

200 {
  "session": { ... },
  "answer":  { "id": "t-...", "turn_no": 2, "role": "candidate", "text": "...", "submitted": true },
  "decision": { "action": "follow_up" | "next_question", "source": "model" | "rules" | "quota" | "guard" },
  "next_question": { "id": "...", "text": "...", "follow_up": false },
  "turn": { ... },
  "follow_ups_remaining": 4, "skips_remaining": 2, "timer_remaining_ms": 1198000
}
```

The server decides follow-up or next question. The client never chooses. The five-follow-up quota is
enforced on the server: once it is spent, the next turn is always a new question.

### TURN_END (voice path)

This is the client's silence boundary, and it is the same call as `answers` with the timing attached:

```
POST /api/v1/sessions/:id/turns/end
{
  "event": "TURN_END",
  "question_id": "PM-0042",
  "turn_id": 5,
  "silence_duration_ms": 3000,
  "audio_end_timestamp_ms": 46000,
  "transcript": "optional client-side transcript",
  "audio": { "started_at_ms": 34000, "ended_at_ms": 46000, "bytes": 24000, "mime": "audio/webm" }
}
```

Same response shape as `answers`, plus `turn_end`. The turn keeps `silence_duration_ms`,
`ended_at_ms` and `started_at_ms` so a report can line the transcript up with the audio.
Audio segments are stored as metadata only: raw voice retention is still an open decision
(brief 13.6), so the bytes are not kept unless `RETAIN_AUDIO=true`. With retention on, the bytes go to
the configured object store (`STORAGE_DRIVER`: `memory`, `local`, `mega`, `s3`) and the record keeps the
key and a SHA-256 of the file.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/v1/sessions/:id/audio` | `retain_audio`, the storage driver in use, and one entry per segment: `id`, `turn_no`, `question_id`, start and end milliseconds, `bytes`, `mime`, `retained`, `stored`, `storage_driver`, `delete_after` |
| GET | `/api/v1/sessions/:id/audio/:segment_id` | The bytes as `audio_base64` with its `mime`. `404 not_retained` when the segment was metadata only, `502 storage_failed` when the object store cannot be read |

Audio is served through the API, for the owner only, so no public link to the object store is ever
created.

### The rest of the session

| Method | Path | Body | What it does |
|---|---|---|---|
| POST | `/api/v1/sessions/:id/next` | - | Retry-safe: returns the open question, or asks the next one |
| POST | `/api/v1/sessions/:id/skip` | - | Skips the open question; `409 no_skips` after two |
| POST | `/api/v1/sessions/:id/draft` | `{ "text": "..." }` | Autosaves the answer being spoken; own rate bucket |
| POST | `/api/v1/sessions/:id/heartbeat` | - | Charges the clock, returns `timer_remaining_ms` and status. Poll this every 10-15 seconds |
| POST | `/api/v1/sessions/:id/resume` | - | After a drop or refresh: session, every turn, the draft, remaining time |
| POST | `/api/v1/sessions/:id/end` | `{ "draft": "..." }` | Ends the interview, appends the closing line |
| GET | `/api/v1/sessions` | - | Every interview for this identity, newest first, with `overall_score` and `evaluation_status` |
| GET | `/api/v1/sessions/:id` | - | Session, every turn, evaluation status. Charges the clock |
| DELETE | `/api/v1/sessions/:id` | - | Deletes the interview, its turns, audio records and evaluation |

### Voice helpers

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/v1/sessions/:id/transcribe` | `{ "audio_base64", "mime" }` or `{ "transcript" }` | `{ text, provider, synthetic }` |
| POST | `/api/v1/sessions/:id/speech` | `{ "text" }` | `{ text, audio_base64, content_type, duration_ms_estimate, provider }` |

With the stub providers, `speech` returns `audio_base64: null` and an estimated duration: speak the
text with the browser voice, exactly as the prototype does. Set `TTS_PROVIDER` for real audio.

## Evaluation, report, plan

### Ask for the evaluation

```
POST /api/v1/sessions/:id/evaluation
200 { "evaluation": { "status": "ready", "attempts": 1, "report": { ... }, "delete_after": "..." },
      "reused": false }
```

- Only for a finished interview (`409 not_finished`).
- No submitted answers means nothing to score (`422 no_answers`), never a blank report.
- A ready report is never regenerated (`reused: true`).
- A failed attempt is stored as `failed` with a reason and `retryable: true`, and the call can be
  repeated up to five attempts (`429 too_many_attempts`).
- `report` is the guarded shape: `overall_score` (the mean of the competency scores, recomputed by the
  guard), `competency_scores[]` with a reason each, `strengths`, `improvement_areas`, `suggestions`,
  `model`. Any quote in a reason is a sentence the candidate actually said; anything else is stripped.

Poll `GET /api/v1/sessions/:id/evaluation` for `{ evaluation, status }` where status is
`none | pending | ready | failed`. With the stub evaluator the POST returns ready immediately; with a
real model it takes as long as the model takes, which is why the front end should show its waiting
state on the POST.

### Report and transcript

```
GET /api/v1/sessions/:id/report
{ "session": {...}, "evaluation": {...}, "transcript": [ { "turn_no", "role", "question_id", "text", "skipped", "submitted", "is_follow_up" } ] }
```

### Learning plan

```
POST /api/v1/plans  { "session_id": "s-...", "hours_per_week": 4, "weeks": 4 }
{ "plan": { "id": "p-...", "items": [ { "week": 1, "title", "focus_area", "minutes", "actions": [...], "done": false } ],
            "total_minutes": 480, "progress_percent": 0 } }
```

The plan comes from the report's `improvement_areas` plus focus areas never practised.

| Method | Path | What it does |
|---|---|---|
| GET | `/api/v1/plans` | Every plan for this identity |
| GET | `/api/v1/plans/:id` | One plan |
| PATCH | `/api/v1/plans/:id` | `{ "items": [ { "week": 1, "done": true } ] }` |

### Progress

```
GET /api/v1/progress
{ "interviews_taken": 3, "interviews_scored": 2, "average_overall_score": 3.4,
  "competencies": [ { "name": "Diagnosis", "average": 3.0, "samples": 2 } ],
  "focus_areas_practised": ["metrics"], "history": [...], "retention_days": 30 }
```

## Rules the server enforces

| Rule | Value | Where it shows |
|---|---|---|
| One active interview per user | - | `409 already_running` |
| Interview length | 20 minutes | `end_reason: "time_up"`, `timer_remaining_ms: 0` |
| Clock | server-side, charged on every session call, at most 30 seconds per gap | a closed tab cannot freeze the timer |
| Dropped connection | a gap over 2 minutes ends the session as `dropped`, completed turns kept | `POST resume` returns the log |
| Follow-ups | 5 per session | `follow_ups_remaining` |
| Skips | 2 per interview | `409 no_skips` |
| Answer length | 4000 characters | `400 too_long` |
| Session content | 200 KB | `413 session_too_large` |
| Evaluation attempts | 5 per interview | `429 too_many_attempts` |
| Evaluation retention | 30 days | `delete_after` on every evaluation |
| Rate limits | per identity per minute: 60 session calls, 40 drafts, 6 evaluations, 10 identities | `429 rate_limited` |

Every value is an environment variable; see `backend/.env.example`.

## Error codes

`identity_required` `bad_json` `not_found` `method_not_allowed` `invalid_input` `already_running`
`not_running` `not_finished` `out_of_order` `duplicate` `empty_answer` `too_long` `session_too_large`
`no_skips` `no_answers` `too_many_attempts` `rate_limited` `bad_event` `asr_failed` `tts_failed`
`evaluator_failed` `no_report` `internal`

`retryable: true` means the client may repeat the same call unchanged.

## The order the front end calls them

```
POST /identity                     once per browser
GET  /libraries                    setup screen
POST /sessions                     Start
   loop:
     POST /sessions/:id/heartbeat  every 10-15s while the candidate talks
     POST /sessions/:id/draft      as they speak or type
     POST /sessions/:id/turns/end  when the silence threshold fires (or /answers if typed)
     POST /sessions/:id/speech     for the interviewer's next line, if not using the browser voice
POST /sessions/:id/end             when the timer ends or the candidate ends it
POST /sessions/:id/evaluation      the waiting state lives here
GET  /sessions/:id/report          report screen
POST /plans                        learning plan screen
PATCH /plans/:id                   ticking an item off
GET  /progress                     dashboard
```

A dropped connection: `POST /sessions/:id/resume` with the stored token returns the whole log.

_Last verified: 2026-12-16 against `backend/` at commit 36d2a2d, and against the deployed service. Owner: Saadurya._
