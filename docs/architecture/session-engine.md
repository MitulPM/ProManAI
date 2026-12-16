# The session engine

One file, `backend/src/session.js`, owns everything about an interview that the client must not be
trusted with: the clock, the order of questions, how many follow-ups may be asked, how many skips are
left, and how an interview ends.

## The rules, and where each is enforced

| Rule | Value | Enforced by | What the client sees |
|---|---|---|---|
| One active interview per user | - | `start()` refuses a second | `409 already_running` |
| Interview length | 20 minutes | `charge()` | `timer_remaining_ms` reaching 0, `end_reason: "time_up"` |
| Clock | server-side, charged on every session call, at most 30 seconds per gap | `charge()` | a closed tab cannot freeze the timer |
| Dropped connection | a gap over 2 minutes ends the interview as `dropped` | `charge()` | `POST resume` returns the log, `end_reason: "dropped"` |
| Follow-ups | 5 per session | `answer()` checks the quota before it asks the model | `follow_ups_remaining` |
| Follow-ups per question | from the question's difficulty | `answer()` | - |
| Skips | 2 per interview | `skip()` | `409 no_skips` |
| Answer length | 4000 characters | `answer()` | `400 too_long` |
| Session content | 200 KB | `answer()` | `413 session_too_large` |
| End of questions | the bank has no unasked question left | `nextQuestionTurn()` | a wrap-up question, then the closing line |

Every value is an environment variable. See [../reference/environment.md](../reference/environment.md).

## Why the clock is charged per call, with a cap

A timer that runs in the browser can be stopped by closing the tab. A timer that runs only on the
server cannot see time pass between calls. This build does both halves: every session call charges the
time since the last one, and one call can charge at most 30 seconds. So a client that disappears for ten
minutes does not come back to a finished interview by accident, and a client that keeps calling cannot
be charged twice for the same seconds.

A gap over two minutes is different: that is a dropped connection, and the interview ends as `dropped`
with every completed turn kept. `POST /api/v1/sessions/:id/resume` then returns the whole log, so the
candidate can read what happened and ask for the report.

## The life of one turn

```
1. The server picks a question and stores it as an interviewer turn with its question id.
2. The client speaks it, the candidate answers.
3. Silence threshold reached -> the client sends TURN_END with the silence duration and audio timing.
4. The server:
     stores the candidate turn (transcript, timing, silence)
     asks the model, or applies the rules, whether to follow up
     checks the session quota and the question's own allowance
     asks either a follow-up on the same question or the next question
5. The client speaks the next turn.
```

The decision is the server's. A client that decides on its own will be out of step with the quota, and
the next answer will be refused as `out_of_order`.

## The TURN_END contract

```json
{
  "event": "TURN_END",
  "session_id": "s-...",
  "question_id": "PM-0042",
  "turn_id": 5,
  "silence_duration_ms": 3000,
  "audio_end_timestamp_ms": 46000,
  "audio": { "started_at_ms": 34000, "ended_at_ms": 46000, "bytes": 24000, "mime": "audio/webm" }
}
```

The server accepts three shapes of the same call: the client's own transcript (`transcript`), raw audio
(`audio_base64`), or only the silence boundary, in which case the server transcribes with the ASR
provider. With the stub provider that produces a clearly marked synthetic transcript, which is what
makes the whole flow testable before any key exists.

The audio itself is not stored. The turn keeps the timings, the silence duration and the byte count, so
a report can line the transcript up with a recording later without keeping the recording.

## Ending an interview

Three ways, and the server records which one:

- `user_ended`: the candidate pressed End.
- `time_up`: the clock reached zero.
- `dropped`: the client vanished for more than two minutes.

Every ending does the same four things: keep an answer still being worked on as an unsubmitted turn,
append the closing line, clear the open question, and mark the session complete. Only submitted answers
are ever scored.

## Starting an interview

The client sends a level (`APM` or `PM`), an industry and a focus area, and may send a difficulty.

The level picks a default difficulty (APM easy, PM medium). If the bank has nothing at that level for
that focus area, the nearest level is used.

The stored session keeps three related values: `difficulty_requested` (what the setup asked for),
`difficulty_source` (`requested` or `level_default`), and `difficulty` (what is actually being asked).
The public session the API returns carries `difficulty` only, so a client shows the difficulty in use
rather than the one the candidate picked. Today the bank has no easy questions at all, so an APM
interview runs at medium, and `difficulty: "medium"` is what the response says.

The industry narrows the questions. Questions from the chosen industry and from `Cross-industry` are
preferred; if none are left, any industry is used rather than stopping the interview.

## What the client must not do

- Decide follow-up versus next question.
- Decide that the interview has ended because the timer in the browser says so.
- Send an answer for a question id that is not open.
- Reuse a token across people. The token is the identity in this build.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
