# Scope of this build

## In

The Practice pillar, end to end, on the server:

- Interview setup inputs: level (APM or PM), industry, focus area, optional difficulty.
- A 20-minute session with a server-owned clock, question serving with stable ids, turns, the TURN_END
  boundary, follow-ups under a session quota, skips, drafts, resume after a drop, and three ways to end.
- Evaluation after the interview, behind the output guard, with retries and a 30-day retention date.
- A report with the transcript, a learning plan built from the report's gaps, and a progress view.

## Out

| Not in this build | Why |
|---|---|
| Interview Experiences and peer mock interviews | The second pillar. Its architecture is undecided and it needs identity beyond an anonymous token |
| The learning roadmap's resource directory and the PM AI tools directory | The third pillar. The plan exists; the content library does not |
| Streaks, XP and gamification | Design undecided; the prototype shows sample state only |
| Accounts, sign-in, cross-device identity | Open decision: [decisions/0010-no-sign-in.md](../decisions/0010-no-sign-in.md) |
| Storing candidate audio | Open decision on retention and consent; only timings are kept |
| Terms of Service and Privacy Policy | Required before real candidates use it, not written |
| Payments or subscriptions | The product is free to candidates; there is nothing to charge for in this build |

## What "done" means for this build

A front end can complete a real interview against the service, get a report, get a plan, and come back
later with the same token to see both. Every rule in the brief that the engine owns is enforced and
tested. Every model slot runs on a stub, and each swaps to a real provider without a code change.

That is now true of the deployed preview as well as of a local run: one interview was taken end to end
against `https://promanai-prototype-git-features-saaduryas-projects.vercel.app/api/v1` on 2026-12-16.

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`. Owner: Saadurya._
