# Roadmap

What is done, what is next, and what is undecided. For how work moves through the board, see
[decisions/README.md](decisions/README.md) and Jira, project SCRUM, board 1.

## Done

- **The concept prototype**, reworked to the three-pillar direction: pillar navigation, five-step
  interview setup with industry inside it, the labelled sample interview, the feedback report, daily
  practice, peer mocks, experiences, the dated roadmap and the PM AI tools directory.
- **The backend service**, on branch `backend-service`: sessions, turns, TURN_END, question serving from
  the Google Sheet, evaluation behind the output guard, report, plan and progress, with 44 tests. Interview audio sits behind a storage driver: MEGA on its free plan, or any S3-compatible bucket.
- **The question bank**, 769 prompts across 15 competencies, folded into the five focus areas the report
  scores.
- **The decisions that make it deployable**: Vercel for hosting, Neon for storage, the sheet as the
  question source, no sign-in for this build.
- **A deployed service**: a Vercel branch preview of `Features` at commit `36d2a2d`, running the Postgres
  store against Neon and the question bank against the sheet. One interview was taken end to end through
  it on 2026-12-16. [how-to/deploy.md](how-to/deploy.md#the-deployment-that-exists)

## Next

1. **Promote the preview, after one interview through the UI.** The deployment exists; what is left is the
   team running an interview through it, then promoting it to production.
   [how-to/deploy.md](how-to/deploy.md)
2. **The UI against the real service.** The voice loop is the new work: voice activity detection,
   TURN_END on the silence threshold, speaking the next question, and a state for each.
   [frontend-guide.md](frontend-guide.md)
3. **One real model per slot**, starting with the evaluator, because it is the one whose output a
   candidate reads. Then the per-turn model, then speech to text.
4. **The rubric.** Replace the placeholder with the team's criteria, scale and weights. One file for the
   prompt, one list for the competencies.
5. **Easy questions in the bank.** There are none today, so APM interviews run at medium.

## Undecided

| Decision | Why it matters | Owner |
|---|---|---|
| Login and what an account means | Peer mocks and shared experiences need identity | Team |
| Rubric criteria, scale and weights | The report is only as good as it | Team |
| Evaluator model, and who pays for it | The only recurring cost in the product | Team |
| Raw voice retention, consent and deletion | Required before real candidates, and it decides whether a report can quote audio | Team |
| Silence thresholds per question type and difficulty | The difference between an interview that feels natural and one that interrupts | Lead and Ajit |
| Partial report for an early end or a lost connection | Changes what an interrupted candidate sees | Team |

## Later

- The Experiences pillar: the experience library, peer mock booking, and the identity that needs.
- The Learn pillar: the resource directory and the AI tools directory behind the plan.
- Streaks and XP, once the design is settled.
- Terms of Service and a Privacy Policy, before real candidates.
- A queue for evaluation, if a real model makes the in-request wait too long.

_Last verified: 2026-12-16. Owner: Saadurya._
