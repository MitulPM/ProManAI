# Store interview audio on MEGA

How the object store works, what exists today, and what to do when it has to be set up again. The
records (sessions, turns, evaluations, plans) live in Postgres; this page is only about the audio files.

## What exists today

| Thing | State |
|---|---|
| MEGA account | `mysticviolet2026@gmail.com`, free plan, 21 GB, folder `ProManAI`. Created and email-verified 2026-12-15 |
| Login | In the team vault as `MEGA - ProManAI storage (mysticviolet2026@gmail.com)` (username and password). The recovery key was not downloaded; it can be exported later from Settings, Security |
| Session string | Generated and held outside the repository, at `~/.promanai/mega-session.json` on the build machine. It is not committed and not in the docs. A deployment needs it as `MEGA_SESSION` |
| Live check | `npm run storage:check` passed against the real account on 2026-12-15: put, read back with a matching SHA-256, head, list, remove, and confirmed gone |
| Developer approval | Not sent yet. The request to `api@mega.io` is drafted and waiting on the owner's go-ahead: see [below](#developer-approval) |
| On the deployment | Not set. The Vercel preview has no `MEGA_SESSION`, so `/api/v1/health` reports `storage.driver: memory`, `durable: false`. Retention is off there too, so nothing is written |

## How it is wired

`STORAGE_DRIVER=mega` selects the driver. The engine talks to one interface, so nothing else changes:

| Call | What it does |
|---|---|
| `put(key, bytes, {contentType})` | Uploads one file into `MEGA_FOLDER` |
| `get(key)` | Reads it back |
| `head(key)` | Existence and size |
| `remove(key)` | Deletes it |
| `list(prefix)` | Lists the folder |

Audio is written only when `RETAIN_AUDIO=true`, one file per answer segment. The segment record in
Postgres keeps the key, the byte count and a SHA-256, so a file can be found and checked later. A
storage failure is recorded on the segment and never fails the interview.

MEGA has one flat namespace per account, so a key becomes a file name: `/` is stored as `__`. Files are
never shared publicly; `GET /api/v1/sessions/:id/audio/:segment_id` reads the object on the server and
returns it to the owner, so no public link exists anywhere.

## Setting it up again

1. Sign in to the MEGA account, or create one on the address that should own the files, and verify the
   email.
2. Generate a session string. This needs the password once, and the printed string is a live login. Keep
   the output out of the repository: the script deliberately does not log out at the end, because
   closing the client invalidates the session it just printed.
3. Put the string where the service runs. On Vercel that is a project environment variable, marked
   secret, named `MEGA_SESSION`, alongside `STORAGE_DRIVER=mega`. Locally, export it in the shell or keep
   it in a file outside the repo and source it. `.env` is gitignored, but the session string does not
   belong in the repository even there.
4. Prove it works before trusting it. The check writes one small object under `healthcheck/`, reads it
   back, compares the SHA-256, lists it, removes it and confirms it is gone, printing the driver, the key
   and the result of each step.
5. Only then turn retention on: `RETAIN_AUDIO=true`.

The two commands, in order:

```
# 2. a session string, once
MEGA_EMAIL=you@example.com MEGA_PASSWORD='...' npm run storage:session > /tmp/mega-session.json

# 4. the live check
STORAGE_DRIVER=mega MEGA_SESSION="$(cat /tmp/mega-session.json)" npm run storage:check
```

## Limits to keep in mind

- 20 GB on the free plan (21 GB shown in the account). At roughly 150 KB per answer and ten answers an
  interview, that is on the order of 13,000 interviews (an estimate, not a measurement).
- Uploads use storage quota, not transfer quota. Downloads count against a transfer limit measured per
  IP address over six hours for free accounts, and only once a file has been fully transferred more than
  10 times.
- One flat namespace and one session per process. MEGA is not built to be a backend for a busy
  application; that is the reason the `s3` driver exists as the next step.
- MEGA is zero-knowledge: without the recovery key a forgotten password cannot be reset, and the files
  are gone. The password is in the vault; the recovery key is not.

## Developer approval

MEGA's Terms of Service (clause 23) say an application may use the API only after registering at MEGA's
developer registration page and getting approval under its application approval process, which is
available on request from `api@mega.io`. There is no self-serve form today: the developers page links
the C++ SDK and source code, and points at that address.

State: the request is drafted. It describes ProManAI as an AI mock-interview platform that stores
interview audio in a MEGA account owned by the team, names the owner as contact, and asks for the
approval and licence agreement. It has not been sent: sending it is the owner's call. Until it is
approved, this is a prototype using an ordinary account, not a released product.

## Before real candidates' audio is stored

| Needed | Why |
|---|---|
| The retention and consent decision | `RETAIN_AUDIO` is off. Storing a candidate's voice needs their consent and a stated deletion window, and that decision is still open (brief 13.6) |
| MEGA's approval | Clause 23, above |
| `MEGA_SESSION` on the deployment | Nothing is stored until the deployed service can sign in |
| A quota check | 20 GB is plenty for a prototype and not a plan. Watch `GET /api/v1/health` and the account's usage |
| The deletion path run once | `npm run db:purge` removes expired objects before their records. Run it against the live account once to see it work |

_Last verified: 2026-12-16 against commit 36d2a2d on branch `Features`, and against the deployed preview. Owner: Saadurya._
