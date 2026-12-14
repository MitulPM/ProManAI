# 0007 - Hosting on Vercel, with the backend as a serverless function

## Status
Decided, 2026-12-14.

## Context
The prototype already deploys to Vercel as a static site, and the team's Vercel login is available. The
backend is a small HTTP service with no framework, no build step, and one dependency it loads only when a
database is present, so it can run as a single serverless function next to the site.

A second host would have meant two deployment stories in every document, two sets of environment
variables, and two places for a deploy to go wrong.

## Decision
Vercel hosts the site and the backend. `api/[...path].js` is one catch-all function that hands every
`/api/*` call to the same router the tests use. `vercel.json` keeps `/api/` out of the single-page-app
rewrite, so a deep link to the site still works and an API call is never swallowed, and it gives the
function a 60 second `maxDuration` because an evaluation call waits for the strong model.

There is no other host for the backend. The Netlify adapter this build briefly carried has been removed.

## Consequences
- One host, one set of environment variables, one place to look when a deploy fails.
- The function needs `DATABASE_URL` and `STORE=postgres`. An in-memory store does not survive between
  invocations.
- A 60 second function limit is enough for a stubbed or fast evaluator. If a plan caps duration lower,
  run the evaluation on a queue and let the client poll `GET /sessions/:id/evaluation`.
- The adapter has been exercised against a simulated function event, not against Vercel itself. The first
  real deploy is the first real test of the bundler.

## Related
- [../how-to/deploy.md](../how-to/deploy.md)
- [../stack.md](../stack.md)
