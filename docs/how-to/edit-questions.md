# Add or change a question

Questions live in the Google Sheet, tab `QUESTION BANK`. Editing the sheet is the whole job; there is no
import step and nothing to redeploy.

## Adding a question

Add a row with at least:

| Column | What to put |
|---|---|
| `ID` | The next free `PM-####`. Never reuse an id: reports refer to it |
| `Competency / category` | One of the 15 names already in the sheet, spelled the same. A new name is filed under Product Sense and reported as unmapped |
| `Priority` | `P0`, `P1` or `P2`. P0 questions are asked first |
| `Difficulty` | `Easy`, `Medium`, `Hard`. `Easy-Medium` is treated as medium |
| `Interview question` | The question, as the interviewer should say it |
| `Industry` | An industry the setup screen offers, or `Cross-industry` |

The rest of the columns (`Subskill`, `Product / brand context`, `Evidence`, `Reported at`,
`Report / guide date`, `Source identification`, `Public source URL`, `Practice status`) are carried with
the question and are not shown to a candidate. Fill them as the bank already does.

## When the change takes effect

The service reads the sheet when an instance starts and holds it in memory. A change appears on the next
cold start: a new deploy, or a period of inactivity on the host. There is no polling, on purpose, so the
sheet is not fetched on every request.

## If the sheet is unreachable

The service serves the 30 questions in `backend/questions/*.md` and says so on `/api/v1/health`:

```
"question_source": { "kind": "markdown-fallback", "error": "the sheet answered 403", ... }
```

The usual causes are the sheet being made private, the tab being renamed, or the id changing.

## Changing the mapping or the derived limits

`backend/questions/_meta.json` holds:

- `sheet.competency_map`: which of the 15 competencies belongs to which focus area.
- `sheet.difficulty_map`: how sheet difficulty words map onto easy, medium and hard.
- `focus_areas`: the five focus areas and the five competencies the report scores.
- `difficulty_defaults`: which difficulty a level starts at.

The time limit and the follow-up allowance per question are derived from difficulty in
`backend/src/questions/sheet.js`, in one function each.

## The repo questions

`backend/questions/*.md` are the fallback. Format:

```
## ps-easy-01
difficulty: easy
levels: APM, PM
time_limit_s: 180
follow_ups: 2
question: You are the PM at {company}, which runs {context}. How would you improve it for {user}?
follow_up: Who are you deliberately not building for?
```

A malformed file stops the service at boot and names the file and the question id, rather than serving a
broken question.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
