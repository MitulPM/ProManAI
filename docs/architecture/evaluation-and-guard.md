# Evaluation and the guard

Scoring is a separate pipeline that runs only after the interview has ended, on a stronger model than
the live conversation uses. Nothing it says reaches a candidate without passing the guard first.

## The pipeline

```
finished interview
   -> submitted answers, in order, with their question ids
   -> evaluator (strong model, JSON only)
   -> guard: shape, competencies, quotes, score arithmetic
   -> stored report with a 30 day delete date
   -> report screen, then the learning plan
```

1. `POST /api/v1/sessions/:id/evaluation` starts it. A finished interview with no submitted answers
   answers `422 no_answers`: there is nothing to score, and a blank report is worse than an honest no.
2. The evaluator is asked for one JSON object: a score per competency with a reason, plus strengths,
   improvement areas and suggestions.
3. The guard decides whether any of it is shown. See below.
4. A stored report is never regenerated. Asking again returns the same one with `reused: true`.
5. A failed attempt is stored as `failed` with a reason, and stays retryable up to five attempts.
6. Evaluation records carry `delete_after` (30 days by default) and are purged on every evaluation read
   and by `npm run db:purge`.

## The guard

The guard is `server/guard.js`, the same file the prototype uses, imported rather than copied so the two
cannot drift. It is the single place where a model's output is domesticated.

| Check | Reason code | What it catches |
|---|---|---|
| Prompt leak | `prompt_leak` | Text that mentions system prompts or hidden instructions, markup like `<system>`, or a six-word sequence copied from the hidden prompts |
| Model answer | `model_answer` | Text offering a "model answer", "ideal answer", "how I would answer" |
| Shape | `bad_shape`, `not_text`, `bad_length`, `missing_score:<name>` | A question under 10 or over 500 characters; a report missing an expected competency or with a non-numeric score |
| Quotes | (silent repair) | Any sentence presented as evidence that the candidate did not say is removed. Real quotes are kept |
| Scores | (recomputed) | Scores are clamped to 1-5 in half steps, and the overall score is recomputed as the mean. The model's own overall is discarded |

A question that fails the guard is never shown: the engine asks the bank for the next candidate instead.
A report that fails is stored as `failed` and never partially shown.

## The rubric, for now

The rubric itself is still an open decision, so this build ships a documented placeholder and says so
wherever a version can be read: `rubric_version: "v0-draft-2026-12"` on `/api/v1/health`, on
`/api/v1/libraries` and on the stored evaluation record.

- The five competencies of the focus area, from `backend/questions/_meta.json`.
- Each scored 1 to 5 in half steps.
- Equal weights, and the overall score is their mean.

Replacing it means changing the competency lists and the evaluator prompt, both in one place each. The
report shape stays the same, so the UI does not change when the real rubric lands.

## What the evaluator sees

Only what the candidate said: the submitted answers, in order, with the focus area and level. It does
not see the questions' hidden follow-up rules, the guard's rules, or the session's internal state. That
is deliberate: an evaluator that knows the rubric's scoring mechanics tends to write for them.

## Failure behaviour

| Situation | What happens |
|---|---|
| The model is down or times out | `failed`, `failure.reason: "evaluator_failed"`, retryable |
| The model returns prose instead of JSON | `failed`, retryable; the raw text is never shown |
| The model leaks its instructions or writes a model answer | `failed`, `failure.reason: "prompt_leak"` or `model_answer` |
| The model invents a quote | The quote is removed and the report is shown without it |
| The model returns a competency twice or omits one | `failed`, `missing_score:<name>` |
| Five attempts used | `429 too_many_attempts`; the interview keeps its last state |

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
