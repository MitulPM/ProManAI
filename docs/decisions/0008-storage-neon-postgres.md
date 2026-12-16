# 0008 - Storage on Neon Postgres, no Supabase

## Status
Decided, 2026-12-14.

## Context
Interviews, turns, evaluations and plans have to survive a restart and be reachable from more than one
device. The design document from the 1 December call named Supabase. The team set Supabase aside over an
unresolved safety concern and the storage decision stayed open.

## Decision
Neon Postgres, on its free tier. One schema, six tables, each entity stored as a document in `data jsonb`
with the columns needed for lookups and retention beside it. A dependency-free in-memory store with the
same interface is the default, so the service runs with no database at all.

No Supabase: no project, no table, no key, nothing to remove later.

## Consequences
- One database to provision, and a connection string is the only configuration.
- Postgres keeps the queries simple: the engine never has to care which store it is talking to.
- The Postgres path is written and tested against a fake client, and since 2026-12-16 it also runs
  against a live Neon database: the preview deployment reports `store: postgres` and keeps its records
  between invocations.
- The in-memory store is single instance only. That is fine locally and wrong on a serverless host,
  which is why the function needs `DATABASE_URL`.

## Related
- [../stack.md](../stack.md)
- [../how-to/deploy.md](../how-to/deploy.md)
