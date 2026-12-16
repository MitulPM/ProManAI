# Front end guide

Everything needed to build the UI against the running backend, in the order you will need it. Written for
whoever is doing the front end work, with no assumption that they have read the backend code.

The API reference is [backend-rest.md](backend-rest.md). This page is how to use it.

## 1. What you are building

Six screens and one loop.

| Screen | What it does |
|---|---|
| Entry | One call to get an identity, then into the app. No sign-up |
| Setup | Level, industry, focus area, difficulty. Then start |
| Live interview | Speak the question, listen, capture the answer, decide when the turn ended, repeat |
| Report | The score per competency with reasons, strengths, gaps, suggestions, the transcript |
| Plan | Weeks and items built from the report, with progress |
| Dashboard | Interviews taken, average score per competency, history |

The loop is the only hard part. Everything else is a form and a list.

## 2. Getting connected

```
POST /api/v1/identity
-> { "user_id": "u-...", "token": "pm_...", "kind": "anonymous" }
```

Keep the token in localStorage under whatever key you use; the prototype uses `pm_token`. Send it on
every call:

```
Authorization: Bearer pm_...
```

Base path is `/api/v1` on the same origin. In development the Vite proxy sends `/api` to port 8787, so
run the backend there (`PORT=8787 npm run api:backend`); the backend's own default port is 8788. Against
the deployed preview, the same origin is
`https://promanai-prototype-git-features-saaduryas-projects.vercel.app`.

There is no sign-up, no password and no email. Losing the token loses the history, which is the trade the
team chose for now: [decisions/0010-no-sign-in.md](decisions/0010-no-sign-in.md).

## 3. Setup

```
GET /api/v1/libraries
```

Returns `levels`, `difficulties`, `focus_areas` (each with its five competencies), `industries` and
`difficulty_defaults`. Industries come from the question bank, so the list matches the questions that
exist.

```
POST /api/v1/sessions
{ "level": "PM", "industry": "fintech-and-payments", "focus_area": "metrics" }
```

```json
{
  "session": { "id": "s-...", "timer_remaining_ms": 1200000, "follow_ups_remaining": 5,
               "skips_remaining": 2, "current_question_id": "PM-0042",
               "current_turn_id": "t-...", "difficulty": "medium" },
  "turn":     { "id": "t-...", "turn_no": 1, "role": "interviewer",
                "question_id": "PM-0042", "text": "..." },
  "question": { "id": "PM-0042", "text": "...", "time_limit_s": 240, "follow_ups_allowed": 2 }
}
```

Two things to respect:

- `difficulty` is what the interview is actually asking, and it can differ from what the user picked.
  The bank has no easy questions today, so an APM interview runs at medium. Show `session.difficulty`,
  not the choice on the setup screen.
- A second start with the same token answers `409 already_running`. Send the user back to the running
  interview, do not create another.

## 4. The interview loop

```
        +--------------------------------------------------+
        |                                                  |
  speak the question                                     |
        |                                                |
  candidate answers                                      |
        |                                                |
  heartbeat every 10-15s  (keeps the server clock honest) |
        |                                                |
  draft autosave while they speak                        |
        |                                                |
  silence threshold reached -> POST turns/end            |
        |                                                |
  next question or follow-up comes back -----------------+
        |
  timer hits zero, or the candidate presses End -> POST end -> POST evaluation
```

### The call that matters

```
POST /api/v1/sessions/:id/turns/end
{
  "event": "TURN_END",
  "question_id": "PM-0042",
  "turn_id": 5,
  "silence_duration_ms": 3000,
  "audio_end_timestamp_ms": 46000,
  "transcript": "what the browser heard",
  "audio": { "started_at_ms": 34000, "ended_at_ms": 46000, "bytes": 24000, "mime": "audio/webm" }
}
```

Send `transcript` if your speech-to-text already has it. Send `audio_base64` instead if you want the
server to transcribe. Send neither and the server will still produce a turn, using its ASR provider.

```json
{
  "answer": { "turn_no": 2, "text": "...", "silence_duration_ms": 3000, "submitted": true },
  "decision": { "action": "follow_up" },
  "next_question": { "id": "PM-0042", "text": "Who are you not building for?", "follow_up": true },
  "follow_ups_remaining": 4,
  "timer_remaining_ms": 1184000
}
```

Render `next_question.text`. Do not decide for yourself whether a follow-up is due: the quota is on the
server, and a client that asks its own follow-up will be out of step and the next answer will be refused
as `out_of_order`.

### Heartbeat and draft

- `POST /api/v1/sessions/:id/heartbeat` every 10-15 seconds while the interview is live. It returns
  `timer_remaining_ms` and `status`. If `status` is `completed`, stop the loop and go to the report.
- `POST /api/v1/sessions/:id/draft` with `{ "text": "..." }` as the candidate speaks. It has its own rate
  budget, so it never blocks a real action.

### Ending

```
POST /api/v1/sessions/:id/end      { "draft": "anything typed but not submitted" }
```

Three end reasons, all set by the server: `user_ended`, `time_up`, `dropped`. The response includes the
whole transcript and the closing line.

## 5. The report

```
POST /api/v1/sessions/:id/evaluation
```

This is the waiting state. With the stub evaluator it returns ready immediately; with a real model it
takes as long as the model takes, so show something honest while it runs.

```json
{ "evaluation": { "status": "ready", "attempts": 1,
  "report": {
    "overall_score": 3.6,
    "competency_scores": [ { "name": "Metric selection", "score": 3.5,
                             "explanation": "Reasonable, but the reasoning could be more explicit. Evidence: \"...\"" } ],
    "strengths": ["..."], "improvement_areas": ["Goal setting"], "suggestions": ["..."],
    "model": "stub-evaluator-1" } } }
```

- `status` is `ready`, `failed` or (between calls) `pending`.
- A failed report is `retryable: true` and has no `report`. Show the failure and a retry, never a blank
  report.
- After five attempts it answers `429 too_many_attempts`. Show the transcript and no retry.
- `422 no_answers` means the candidate submitted nothing. Say so plainly.
- Any quote in an explanation is a sentence the candidate actually said. The guard removes the rest, so
  render quotes as quotes.

`GET /api/v1/sessions/:id/report` returns the same report with the transcript, one entry per turn.

## 6. The plan and the dashboard

```
POST /api/v1/plans   { "session_id": "s-...", "hours_per_week": 4, "weeks": 4 }
PATCH /api/v1/plans/:id   { "items": [ { "week": 1, "done": true } ] }
GET  /api/v1/progress
```

The plan is built from the report's `improvement_areas` plus focus areas the candidate has never
practised. `progress_percent` and `done_items` are computed for you.

## 7. Voice

| Job | Where it happens |
|---|---|
| Speak the question | The browser, with the Web Speech API, unless you set a TTS provider |
| Capture the answer | The browser |
| Decide the turn ended | The browser. Voice activity detection with a silence threshold |
| Transcribe | The browser's speech recognition, or the server's ASR provider |
| Decide follow-up or next | The server |

The target design is Silero VAD in the browser over ONNX Runtime Web, with a short window before the
first turn so the candidate can start thinking, and a per-question-type silence threshold. Until that is
in place, any silence detection works: what the server needs is one TURN_END per turn.

### Playing an answer back

Only build playback if the server says it has the bytes. Retention is off by default, so on a default
deployment there is nothing to play.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/v1/sessions/:id/audio` | `retain_audio`, the storage driver in use, and one entry per segment with `id`, `bytes`, `mime`, `stored`, `delete_after` |
| GET | `/api/v1/sessions/:id/audio/:segment_id` | `{ audio_base64, mime }`, or `404 not_retained` when that segment was metadata only |

Read `retain_audio` first. When it is false, or a segment has `stored: false`, show no play control
rather than a broken one. When it is true, decode `audio_base64` and play it from a blob URL; do not
build a link to the object store, because there is no public link to build.

Two details worth building early, because they change how the interview feels:

- **A manual "I'm done" control.** It ends the turn immediately and is the escape hatch when detection
  guesses wrong.
- **Speculative inference.** Start the next-question request during the silence window; discard it if the
  candidate speaks again. This is what hides most of the model's latency.

## 8. Errors, and what to show

The full list with statuses is [reference/errors.md](reference/errors.md). The five you will actually
hit:

| Code | What the user should see |
|---|---|
| `already_running` | "You have an interview in progress", with Resume and End |
| `out_of_order` | Resync quietly: read the session, use `current_question_id`, keep the draft |
| `rate_limited` | Nothing visible. Retry after a second |
| `evaluation` failed | "The report is taking longer than usual", plus retry |
| `no_answers` | "No report: nothing was submitted", plus the transcript |

## 9. Refresh, drops and coming back

- On load, if you have a token, `GET /api/v1/sessions` and look for `status: "in_progress"`. If there is
  one, offer to resume.
- `POST /api/v1/sessions/:id/resume` returns the session, every turn, the draft and the remaining time.
  Render from that, not from local state.
- If the tab was gone more than two minutes, the interview is already `completed` with
  `end_reason: "dropped"`. The log is intact. Offer the report instead of a resume.

## 10. What not to do

- Do not decide follow-ups, skips or endings on the client.
- Do not trust a local timer over `timer_remaining_ms`.
- Do not invent a question id. Use what the server returned.
- Do not send an answer for a question that is not `current_question_id`.
- Do not render a report that failed the guard. There is nothing to render.
- Do not show a stub report as if it were a model's. `report.model` says which produced it.
- Do not assume answer audio exists. Check `retain_audio` on `/sessions/:id/audio` and `stored` per segment.

## 11. Before you call it done

- [ ] An interview can be completed end to end on a phone and on a laptop.
- [ ] A refresh mid-answer loses nothing: the draft comes back.
- [ ] A closed tab for three minutes comes back as a finished interview, with the transcript.
- [ ] A failed evaluation shows a retry, and the retry works.
- [ ] The timer shown matches `timer_remaining_ms` within a second.
- [ ] Nothing in the UI claims a score the report did not return.
- [ ] Playback appears only where the server says the audio was kept, and nothing else.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
