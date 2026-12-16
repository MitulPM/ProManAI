# Error codes

Every error is the same shape, with an HTTP status:

```json
{ "error": { "code": "already_running", "message": "You already have an interview in progress.", "retryable": true } }
```

`retryable: true` means the same call may be repeated unchanged. It is a promise about this error, not
about the next one.

## Identity and requests

| Code | Status | What it means | What to do |
|---|---|---|---|
| `identity_required` | 401 | No bearer token, or one this server does not know | Call `POST /api/v1/identity` once and keep the token |
| `bad_json` | 400 | The body is not valid JSON | Fix the client. Never retry unchanged |
| `not_found` | 404 | No such route, or a session that is not yours | A session belonging to another token answers exactly like one that does not exist |
| `method_not_allowed` | 405 | The path exists, the method does not | Fix the call |
| `invalid_input` | 400 | A level, focus area, industry or difficulty that is not in the library | Read `/api/v1/libraries` for the accepted values |
| `rate_limited` | 429 | Too many calls per minute for this token | Back off. Retryable |
| `internal` | 500 | An unexpected failure | Retry once, then report it |

## The interview

| Code | Status | What it means | What to do |
|---|---|---|---|
| `already_running` | 409 | This token already has an interview in progress | Resume it or end it; a second one is refused, never queued |
| `not_running` | 409 | The interview has already ended | Read the session, then ask for the evaluation |
| `not_finished` | 409 | Asking for an evaluation before the interview ended | End it first |
| `out_of_order` | 409 | The answer is for a question that is not open, or there is no open question | Send the answer for `current_question_id`, or call `next` |
| `duplicate` | 409 | That answer is already recorded | Ask for the next question |
| `empty_answer` | 400 | No text, no transcript and no audio | Send one of the three |
| `too_long` | 400 | Over 4000 characters | The answer is not scored; ask for a shorter one |
| `session_too_large` | 413 | The interview passed 200 KB of content | End it and start a new one |
| `no_skips` | 409 | Two skips already used | - |
| `bad_event` | 400 | A TURN_END call with a different `event` | Send `TURN_END` or use `/answers` |
| `asr_failed` | 422 | Speech to text failed | Retryable when the provider is down; send the client transcript to avoid it |
| `tts_failed` | 502 | Speech synthesis failed | Retryable; the text is still usable with the browser voice |
| `audio_required` | 422 | A real ASR provider is configured and no audio arrived | Send `audio_base64`, or the client transcript |

## Evaluation, plans and progress

| Code | Status | What it means | What to do |
|---|---|---|---|
| `no_answers` | 422 | Nothing was submitted, so there is nothing to score | Show "no report for this interview", not an error page |
| `too_many_attempts` | 429 | Five evaluation attempts used | Keep the last state; do not retry |
| `evaluator_failed` | stored | The model failed; the evaluation record says so | Retry the same call, up to the attempt cap |
| `no_report` | 409 | Asking for a plan before a report exists | Request the evaluation first |

## What the UI should show for each

| Situation | Screen |
|---|---|
| `already_running` | "You have an interview in progress" with Resume and End, not a new interview |
| `out_of_order` | Resync: read the session, use `current_question_id`, do not lose the draft |
| `rate_limited` | A quiet retry after a second or two; never a red error |
| `evaluation` failed but retryable | "The report is taking longer than usual" plus a retry button |
| `too_many_attempts` or `no_answers` | A plain statement, and the transcript, with no retry button |

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
