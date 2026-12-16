# The question bank

The questions an interview asks come from the team's Google Sheet, not from code. The repo holds a small
set of questions too, and the service uses them only when the sheet cannot be read.

## Where the bank lives

`PM_Interview_Question_Bank_2026`, tab `QUESTION BANK`. 769 prompts, 15 competencies, with the source of
every reported question. The service reads it through the Sheet's own CSV endpoint:

```
https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&sheet=QUESTION%20BANK
```

The sheet has to stay readable by anyone with the link for this to work. It is today. If it is made
private, the service keeps working from the repo files and says so on `/api/v1/health`.

Reading it at request time rather than copying it into the repo means there is one place to edit and no
import step to forget. The cost is one fetch per cold start, 383 ms to 854 ms and about 230 KB, after which the
library is held in memory for the life of that instance.

## What each column becomes

| Sheet column | Backend field | Notes |
|---|---|---|
| `ID` | `question.id` | Stable. Sessions and reports refer to it |
| `Competency / category` | `question.category` | Folded into one of the five focus areas, and also kept as `sheet_competency` for display |
| `Priority` | `question.priority_rank` | P0 first. A compound value like `P1 / India: P0-P1` takes its leading value |
| `Difficulty` | `question.difficulty` | `Easy-Medium` (with an en dash) becomes medium |
| `Interview question` | `question.text` | Served as written |
| `Industry` | `question.industry_value` | Used to prefer questions that match the setup choice |
| `Subskill`, `Product / brand context`, `Evidence`, `Reported at`, `Report / guide date`, `Source identification`, `Public source URL`, `Practice status` | carried on the question | Available to a future report or an internal view; not shown to a candidate |

Two fields are not in the sheet and are derived, in `backend/src/questions/sheet.js`:

- **Time limit**: easy 180 s, medium 240 s, hard 300 s.
- **Follow-ups allowed on that question**: easy 2, medium 2, hard 3. The session-wide quota of five
  still applies on top.

## The 15 competencies, folded into five focus areas

The report has five competencies per focus area, so the bank's 15 categories map onto the five. The map
is data, in `backend/questions/_meta.json` under `sheet.competency_map`:

| Focus area | Sheet competencies | Questions |
|---|---|---|
| Product Sense | Product Design / 0-to-1, Product Improvement & UX, AI Product Management & LLMs, Technical Architecture & APIs | 309 |
| Metrics | Metrics & Success Measurement, Root Cause Analysis (RCA), Experimentation & A/B Testing | 174 |
| Strategy | Product Strategy & GTM, Growth, Retention & Monetization, Estimation & Market Sizing, Trust, Safety & Risk | 158 |
| Behavioral | Behavioral, Leadership & Stakeholders, Product Judgment, Fit & Motivation | 77 |
| Execution | Execution, Launch & Delivery, Prioritization & Trade-offs | 51 |

A competency that is not in the map is filed under `product-sense` and reported: the service logs it,
and `/api/v1/health` lists it under `question_source.unmapped_competencies`, so a new category in the
sheet shows up as a warning instead of silently disappearing.

## Difficulty in the bank, as it stands

| Difficulty | Questions |
|---|---|
| Medium | 530 |
| Hard | 239 |
| Easy | 0 |

There are no easy questions. An APM interview asks for easy by default, finds none, and runs at medium.
The stored session keeps `difficulty_requested: "easy"`, `difficulty_source: "level_default"` and
`difficulty: "medium"`; the API returns `difficulty: "medium"` on the session, and the question object
carries its own `difficulty`. Nobody has to wonder why an APM interview felt hard.

Adding easy questions to the sheet is the fix, and it needs no code change.

## Industries

The setup screen offers the industries the bank itself uses, taken from the `Industry` column:

`Cross-industry`, `AI & Developer Products`, `E-commerce & Marketplaces`, `Fintech & Payments`,
`Food Delivery & Quick Commerce`, `Mobility & Travel`, `Productivity & Enterprise`,
`Social Media & Messaging`, `Streaming & Entertainment`, `Tech Products & Platforms`.

A question with `Cross-industry` fits any choice. Selection prefers the chosen industry, then
cross-industry, then anything left, so an interview never stalls for lack of a matching question.

## The fallback

`backend/questions/*.md` holds 30 questions across the five focus areas and three difficulties, written
from the prototype and the 1 December design. They are served when:

- the sheet is unreachable, times out (6 s default) or answers with an error, or
- `QUESTIONS_SOURCE=markdown` is set, which is what the tests do so they never touch the network.

The fallback is reported, not silent: `/api/v1/health` and `/api/v1/libraries` both carry
`question_source.kind` (`sheet`, `markdown` or `markdown-fallback`) plus the error that caused it.

## The fallback bank, by focus area

30 questions, written from the prototype and the 1 December design, two at each difficulty per focus
area:

| Focus area | File | Questions |
|---|---|---|
| Behavioral | `behavioral.md` | 6 |
| Execution | `execution.md` | 6 |
| Metrics | `metrics.md` | 6 |
| Product Sense | `product-sense.md` | 6 |
| Strategy | `strategy.md` | 6 |

Two per difficulty, easy, medium and hard, which is why the fallback can serve an APM interview at easy
while the sheet cannot.

## Editing

Questions: edit the sheet. The next cold start picks it up; a running instance keeps what it loaded.

The competency map, the derived limits, the focus areas and their competencies: `backend/questions/_meta.json`.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`, with the sheet read live on that date._
