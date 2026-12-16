# 0009 - The Google Sheet is the question source, repo files are the fallback

## Status
Decided, 2026-12-14.

## Context
The team's question bank is a Google Sheet: 769 prompts, 15 competencies, with the source of every
reported question. The 1 December design said questions come from categorised libraries in the database.
A database copy would drift from the sheet the moment someone edits it, and an import step is exactly the
kind of thing that gets forgotten.

## Decision
The service reads the sheet at runtime, through the Sheet's own CSV endpoint. Nothing is copied into the
repo. The 30 questions in `backend/questions/` are a fallback for when the sheet cannot be read, and the
service says which source it is serving on `/api/v1/health` and `/api/v1/libraries`.

The mapping from the sheet's 15 competencies to the five focus areas is data, in
`backend/questions/_meta.json`, so a new category needs a map entry, not a code change.

## Consequences
- One place to edit questions, and no import step to forget.
- The sheet has to stay readable by link. If it is made private, the service falls back and says so.
- Each cold start fetches about 230 KB, 383 ms to 854 ms, then holds the library in memory. The sheet was
  read live again on 2026-12-16: 769 questions, 383 ms, no unmapped competency.
- The bank has no easy questions today, so APM interviews run at medium and record both the requested
  and the used difficulty.
- A change to the sheet is picked up on the next cold start, not instantly. That is the trade for not
  polling Google on every request.

## Related
- [../architecture/question-libraries.md](../architecture/question-libraries.md)
- [../how-to/edit-questions.md](../how-to/edit-questions.md)
