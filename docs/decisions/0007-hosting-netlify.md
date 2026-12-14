# 0007 - Hosting on Netlify, with the backend as a function

## Status
Decided, 2026-12-14.

## Context
The prototype deploys to Vercel as a static site. The backend needs somewhere to run: a small HTTP
service with no framework, no build step, and one dependency it loads only when a database is present.

Two things pointed at Netlify. The team's own hosting is Netlify, and the product will be judged on one
place to look rather than two. A second host would have meant two deployment stories in every document,
two sets of environment variables, and two places for a deploy to go wrong.

## Decision
Netlify hosts the site and the backend. `netlify.toml` builds the SPA and sends `/api/*` to
`netlify/functions/api.mjs`, which hands every call to the same router the tests use. The single-page-app
fallback sits below that redirect so it can never swallow an API call.

The backend's Vercel adapter is removed, so there is one deployment path and no ambiguity about which
one is live. The repository's existing `vercel.json` stays exactly as it was before this work: it belongs
to the prototype's front-end preview and has nothing to do with the backend.

## Consequences
- One host to deploy to, one set of environment variables, one place to look when a deploy fails.
- The function needs `DATABASE_URL`. An in-memory store does not survive between invocations.
- The adapter was exercised against a simulated function event, not against Netlify itself. The first
  real deploy is the first real test of the bundler, and that is worth watching.
- If the team ever moves back to Vercel, the adapter is about thirty lines and the router does not care.

## Related
- [../how-to/deploy.md](../how-to/deploy.md)
- [../stack.md](../stack.md)
