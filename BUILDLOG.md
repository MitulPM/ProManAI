# ProManAI build log

What was actually changed, tested and decided, per working session. Jira tracks planned work; this log records what happened. Newest entry on top.

---

## 2026-12-15 (later, 2) - Handover pack checked against what the front end actually needs

**What changed**
- The handover page now says what is proven and what is not, in one table: the engine's rules by the test suite, the question bank live from the sheet, the REST surface through the router and the Vercel handler, MEGA storage live, and the Postgres store, the S3 driver, the model providers and the deployment as not yet run for real.
- The front end guide gained the audio playback section: the two endpoints, why `retain_audio` and `stored` decide whether a play control should exist at all, and that there is no public link to build.
- "What is not built" no longer claims audio storage is missing: it exists and is tested, and is off until consent and retention are decided.
- The open-decisions table now says the bytes go to MEGA when `RETAIN_AUDIO=true`, rather than "never bytes".

**Tested**
- `npm run test:backend`: 44 tests passing. `npm run storage:check` against the live MEGA account: put, read back with a matching SHA-256, head, list, remove, gone.

**Blockers / open**
- MEGA's developer approval is drafted and deliberately not sent; the owner's call.

---

## 2026-12-15 (later) - MEGA account live, storage path proven end to end

**What changed**
- A MEGA account now exists for ProManAI: `mysticviolet2026@gmail.com`, free plan, 21 GB, folder `ProManAI`. Created and email-verified on 2026-12-15. The login is in the team vault; the recovery key was not downloaded.
- The session string is generated and held outside the repository. `npm run storage:session` prints it; the script no longer calls `storage.close()`, because closing logs out the session it just printed.
- Three bugs found by running it for real, all fixed: a session string restores the login but not the file tree, so the driver reloads once on connect; `megajs` encrypts the buffer it is given in place, so the driver uploads a copy; the client keeps its own folder listing, so a delete now drops the file from that listing and a later head answers from the truth.
- New `npm run storage:check`: writes one small object, reads it back, compares the SHA-256, lists it, removes it and confirms it is gone. It prints the driver, the key and each step, and exits non-zero on failure.
- Docs: a new how-to page for the MEGA setup and its limits, plus updates to stack, deploy, environment reference, decision 0011 and the backend README. The developer-approval request is drafted, not sent.

**Tested**
- `npm run storage:check` against the live account, 2026-12-15: put 48 bytes, read back with a matching SHA-256, head, list, remove, gone. The account is empty afterwards; the check cleans up after itself.
- `npm run test:backend`: 44 tests still passing (the driver changes are covered by the fake-client tests).

**Decisions**
- Object storage stays MEGA for now, with the `s3` driver as the path if MEGA's approval or its limits become a problem.

**Blockers / open**
- MEGA's developer approval (Terms clause 23): drafted, waiting on the owner before it is sent.
- `RETAIN_AUDIO` stays off until the retention and consent decision lands.

---

## 2026-12-15 - Interview audio on free cloud storage (MEGA)

**What changed**
- Object storage is now a layer of its own, behind one interface (`put`, `get`, `head`, `remove`, `list`, `describe`) with four drivers selected by `STORAGE_DRIVER`: `memory` (default, this process only), `local` (a directory on one server), `mega` (a free MEGA account, 20 GB) and `s3` (any S3-compatible bucket: Cloudflare R2, Backblaze B2, Supabase, MinIO, S3).
- The MEGA driver uses `megajs` 1.3.10, imported only when that driver is selected, so the default build still installs nothing it does not use. It authenticates with `MEGA_SESSION` (a session string from the new `npm run storage:session`) or with `MEGA_EMAIL` and `MEGA_PASSWORD` for a local run, and writes flat files into `MEGA_FOLDER` (default `ProManAI`).
- The S3 driver signs its own requests (SigV4, `src/storage/sigv4.js`), including presigned URLs, so it adds no dependency either.
- Audio is wired through: with `RETAIN_AUDIO=true`, `TURN_END` writes the segment's bytes to the configured store and the `audio_segments` record keeps the key, the byte count and a SHA-256. A storage failure is recorded on the segment and never fails the turn.
- Two new endpoints: `GET /api/v1/sessions/:id/audio` lists the segments and the driver in use, and `GET /api/v1/sessions/:id/audio/:segment_id` returns one segment as base64 to the owner. No public link is created on the provider.
- `GET /api/v1/health` now reports `storage` beside `store`.
- `npm run db:purge` deletes expired objects before their records, so retention covers the bytes too.
- Docs: new decision record 0011 (why MEGA, why not TeraBox, what each offers a server), plus updates to stack, REST reference, environment reference, handover, deploy how-to, backend README and the storage-options appendix.

**Why MEGA and not TeraBox**
- Both have a real API. TeraBox's Open Platform needs a `client_id`, `client_secret` and `private_secret` that only TeraBox can approve, its `access_token` lasts 2 days with a 30-day refresh token, and its sharded upload requires each shard to be larger than 4 MB, which an answer-sized segment is not.
- MEGA works from an ordinary account: 20 GB free, uploads use storage quota rather than transfer quota, and `megajs` is a maintained Node client. MEGA's Terms require registering the application at its developer page and getting it approved before it is published (clause 23), which is recorded in 0011 as the thing to settle before this is a product feature rather than a prototype.

**Tested**
- `npm run test:backend`: 44 tests passing (31 existing, 13 new in `backend/test/storage.test.js`).
- SigV4: four header-signature vectors and one presigned-URL vector, with expected values produced independently with botocore's `S3SigV4Auth` and `S3SigV4QueryAuth` for the same requests and timestamp.
- Drivers: memory and local round-trips (local also refuses a key that escapes its directory), the S3 driver against a fake bucket that checks every call is signed and round-trips put/get/head/list/delete, and the MEGA driver against a fake client that checks the flat file naming and the round-trip.
- App: retention on stores the bytes and reads them back through the API, retention off writes nothing and answers `404 not_retained`, another identity cannot list a session's segments, and the purge path removes the object before the record.
- Not run against a live MEGA account or a live bucket: this environment has credentials for neither. The first live run is the first thing to try.

**Decisions**
- Object storage: MEGA on the free plan, behind a driver interface, with the S3-compatible driver kept as the fallback that needs no provider approval. Recorded as 0011.
- Raw voice retention stays off by default: the consent and deletion decision is still open, and the storage layer only matters once that decision lands.

**Blockers / open**
- A MEGA account (or an approved TeraBox application) is an account action nobody has taken yet.
- MEGA's developer registration and application approval (clause 23) before this is used by real candidates.

---

## 2026-12-14 (later) - Question bank from the sheet, one host, and the docs pack

**What changed**
- The service now serves the team's question bank from Google Sheets: `PM_Interview_Question_Bank_2026`, tab `QUESTION BANK`, 769 prompts, read over the Sheet's CSV endpoint at startup. No copy in the repo, no import step. The 15 sheet competencies fold into the five focus areas through a map in `backend/questions/_meta.json`; an unmapped competency is filed under Product Sense and reported on `/api/v1/health`.
- The 30 repo questions stay as the fallback when the sheet is unreachable, times out or answers with an error. `/api/v1/health` and `/api/v1/libraries` report `question_source.kind` (`sheet`, `markdown` or `markdown-fallback`) with the reason, so nobody has to guess which questions an interview used.
- Session difficulty is now honest: if the bank has nothing at the requested level for that focus area, the nearest level is used and both values are stored (`difficulty_requested`, `difficulty`). The bank has no easy questions today, so APM interviews run at medium and say so.
- Industry now narrows question selection: the chosen industry first, then `Cross-industry`, then anything left.
- Hosting was briefly Netlify only; on the owner's call later the same evening it went back to Vercel. `api/[...path].js` is the deployment path, `vercel.json` excludes `/api/` from the SPA rewrite and gives the function 60 seconds, and the Netlify adapter is gone.
- Docs pack in the MentorCloud shape, 29 pages: hub, onboarding, five architecture pages, product scope, stack, REST reference, frontend guide, four how-tos, three reference pages, four new decision records with an index of what is still open and who owns it, roadmap, and the prototype notes as an appendix.
- `docs/ProManAI-backend-docs.pdf`: the whole pack as one file with a cover, a contents page with page numbers and working links between sections. It is generated, not committed: `python3 docs/build-pdf.py` rebuilds it, so the repository stays text-only and patches apply cleanly.

**Tested**
- `npm run test:backend`: 31 tests passing (22 API, 9 question bank). The question-bank tests cover the CSV reader (quotes, commas, doubled quotes, CRLF), the sheet mapping (en dash difficulty, compound priority, unmapped competency, derived limits), the loader serving the sheet, the fallback on error and on timeout, markdown mode never touching the network, industry preference and difficulty replacement.
- The real sheet loaded live on 2026-12-14: 769 questions, all 15 competencies mapped, 10 industries, 854 ms.
- The PDF was rendered and its pages inspected: cover, contents with page numbers, section breaks, tables and code blocks.

**Decisions**
- Hosting: Vercel only, recorded as 0007. The Netlify adapter this session briefly carried has been removed, so there is one deployment path.
- Storage: Neon Postgres, no Supabase, recorded as 0008.
- Questions: the sheet is the source, repo files are the fallback, recorded as 0009.
- No sign-in in this build, identity seam kept, recorded as 0010.

**Blockers / open**
- Branch is local: pushing needs a GitHub credential.
- Not deployed: the Netlify site and the Neon database are account actions.
- The Postgres store has still not run against a live database.

## 2026-12-14 - Backend service (branch `backend-service`)

**What changed**
- New `backend/` service, deployable as Vercel serverless functions (`api/[...path].js`), no framework and no build step: sessions, question serving with ids, turns, the TURN_END boundary, evaluation behind the output guard, report, learning plan and progress.
- Storage is Neon Postgres (`STORE=postgres`) with a dependency-free in-memory store as the default, so the service runs with no database. Both stores implement one interface; `backend/src/store/schema.sql` is the schema.
- Question libraries are editable markdown files in `backend/questions/` (30 questions across the five focus areas, three difficulties, APM/PM), parsed at boot with file and id in any error.
- Four model interfaces with working stubs (ASR, next-turn LLM, TTS, evaluator) and a real adapter each, selected by environment variable. `/api/v1/health` reports which are live.
- Identity seam for the login decision's option 3: anonymous token now, accounts later, nothing else in the engine reads the user beyond its id.
- Rules enforced server-side: one active interview, 20 minute clock charged per call with a 30 second cap, 2 minute drop detection, 5 follow-ups per session, 2 skips, answer and session size caps, 5 evaluation attempts, 30 day evaluation retention, every question and report through the guard with the overall score recomputed.
- Docs: `backend/README.md` (run, deploy, stub swap, layout), `docs/backend-rest.md` (the front end's contract) and `docs/stack.md` (every technology with its exact version, the platforms, where each kind of data sits, and what is deliberately absent).
- Vercel is the only host: `api/[...path].js` behind the same router, exercised against a simulated function event. It needs `DATABASE_URL` and `STORE=postgres`.
- Model defaults set to ids checked against the providers' docs on the day: `qwen3-asr-flash`, `qwen-flash`, `claude-sonnet-5-5` with `anthropic-version: 2026-10-21`.

**Tested**
- `npm run test:backend`: 22 end-to-end tests, all passing. Covers the full flow (start to report to plan), one-active-interview, the follow-up quota, skips, the clock and the time-up end, drop and resume, identity isolation, a guard-rejected report being retryable and never blank, invented quotes stripped, attempt cap, retention purge, TURN_END with audio metadata and with only the silence boundary, bad JSON/route/method, and the Postgres store's SQL against a fake client.
- Manual run of `node backend/server.js` with curl through identity, start, answer, end and evaluation; responses inspected.
- Not run against a live Neon database and not deployed: both need account actions.
- Branch pushed to GitHub (`backend-service`, head 13fc694) after the owner authorised access. main untouched, no pull request.

**Decisions**
- Hosting on Vercel serverless, storage on Neon, no Supabase; question libraries as repo data files, not database rows.
- No sign-in in this build (login decision option 3); identity seam kept so accounts can be added without rewriting the engine.
- Rubric shipped as a documented placeholder (five competencies, 1-5 in half steps, equal weights, overall = mean) because the rubric itself is still an open decision.
- Raw audio is not stored by default; only metadata, because voice retention is still open.

**Blockers / open**
- Branch is local: pushing needs a GitHub token for the repo, and deploying needs the owner's Vercel project and a Neon database.

## 2026-11-18 — Remaining prototype tickets (SCRUM-16, SCRUM-17, SCRUM-18, SCRUM-19, SCRUM-20) + docs (SCRUM-12, SCRUM-13, SCRUM-21, SCRUM-22)

**What changed**
- Daily practice page (/daily) for SCRUM-20: five daily topics across the interview categories, streak/XP/XP-today sample state, bonus "PM AI tools explorer" topic that unlocks after the daily five (Oct 10 call direction), "Practise this topic" deep links into interview setup. Navigation: under the Practice group in the menu. Dashboard shows a compact daily-practice card (streak, XP, topics done) linking to /daily. Sample state lives in the mock backend per user, labelled sample.
- Peer mock interviews (SCRUM-17): the mock backend now serves a sample question bank per category; suggested questions for whoever plays interviewer show in the booking modal and on each booked session (expandable).
- Interview experiences (SCRUM-16): company/role search box added next to the industry and round filters.
- Roadmap (SCRUM-18): plan weeks now show real date ranges computed from today ("Week 1 · 18 Nov – 24 Nov") and each week gets a milestone line naming the areas to cover by the week's end date.
- PM AI tools in the journey (SCRUM-19): sample tools are tagged to roadmap topics in the seed data; the roadmap plan shows "AI tools for your plan topics", the directory shows matching tools when a topic filter is selected, and each AI tool card links back to its roadmap topic.
- New docs/ folder: personas-jtbd.md (SCRUM-12), dropped-ideas.md (SCRUM-13), storage-options.md (SCRUM-21, comparison only, no selection), login-decision.md (SCRUM-22, options framed, decision pending).

**Tested**
- `npx tsc --noEmit` clean; `npm run build` clean; `npm run test:api` (mock backend smoke) passed.
- Scripted headless-Chrome run over the changed pages (daily practice, peer mocks, experiences, roadmap, AI tools, dashboard) with zero JS errors; screenshots visually inspected.

**Decisions**
- Gamification state is sample/demo state in the mock backend, not tied to real accounts - matches SCRUM-20's "sample state only" scope.
- SCRUM-22 (login) and SCRUM-21 (storage) documented as options/comparison only; the product decisions themselves stay with the owner and team.

**Blockers / open**
- SCRUM-22 needs the owner's decision recorded; SCRUM-23 (team Jira access) is team-side.

**Review**
- Branch preview updates after push; link is the stable branch URL shared on WhatsApp.

---

## 2026-11-16 — Three-pillar prototype rework (SCRUM-11, SCRUM-14, SCRUM-15, SCRUM-24, SCRUM-25)

**What changed**
- Navigation grouped by pillar: Practice (dashboard / new interview / history), Experiences (interview experiences / peer mocks), Learn (roadmap / PM AI tools), Account, Prototype checks. Old `/ideas/*` routes redirect.
- Opening page (/home) is interview-only: a centered headline ("Practice your PM interview with AI."), honest prototype copy (sample questions, follow-ups, scored feedback report - no duration/voice claims), one "Start an interview" button going straight to the "Set up your interview" steps, and a 1-2-3 Set up / Interview / Review strip (owner picked this centered layout over a plainer left-aligned one). Past sessions and learning progress moved to the Dashboard page (/dashboard). Interview experiences and Roadmap & resources moved into the top bar; the three-line menu keeps the full navigation and opens as an overlay panel. (Revised three times on owner feedback: Raise-copy layout, three-topic layout, then interview-first split from the dashboard.)
- Interview setup is now five steps: Level → Industry → Focus → Microphone → Confirm. Industry step offers 10 sample industries plus "No specific industry", with the industry's fictional company/user/metric/tension card on selection.
- Practice screen labelled "Sample interview"; simulated mic available in prototype builds so the full flow is clickable end to end.
- Report page: each improvement area links up to two matching sample resources with "Open in roadmap" deep links (`/roadmap?topic=…` pre-filters the directory).
- Experience detail: "Practise a <round> interview in <industry>" button opens setup pre-filled.
- Live interview and report headers show the industry name instead of the raw id.
- Deleted `src/options/Hub.tsx` and `src/options/Industry.tsx`. README updated.

**Tested**
- `npx tsc --noEmit` clean; `npm run build` clean; `npm run test:api` (mock backend smoke) passed.
- Scripted headless-Chrome end-to-end run of the full flow (login → setup → live → report → connectors) with zero JS errors; screenshots of every screen visually inspected, desktop and mobile.

**Decisions**
- Voice capture and the feedback engine stay simulated and clearly labelled as prototype; no external AI or voice service added.
- Auth (SCRUM-22) and storage (SCRUM-21) designs left unchanged — open product decisions, not for the prototype to settle.
- Simple opening page and hidden menu kept under SCRUM-11 (dashboard/navigation scope) rather than a new ticket.

- The Option B homepage is an approved starting layout, not the final page: the owner plans streaks or other gamification and tighter interconnection between the non-interview pillars, which will reshape it later.

**Blockers / open**
- Branch `three-pillar-rework` is local only; push to GitHub and the Vercel branch preview await owner's approval and a repo-scoped token.
- Login and storage product decisions remain open.

**Review**
- Walkthrough videos and screenshots shared on WhatsApp (Nov 16). Branch preview link pending push approval.

## Nov 16 (later): landing demo entry (owner-approved)

- Landing page keeps its existing design, but the signed-out call-to-action is now a single "Login" button (header and hero). Clicking it signs into the sample account (demo@promanai.dev) and opens the refined home page directly - a demo entry for reviewers, not real authentication. The real /login and /signup pages are unchanged.
- Replaced the old "Start free" and "I already have an account" buttons per owner direction.
- `npx tsc --noEmit` clean; `npm run build` clean.

**Review**
- Branch pushed to GitHub (`three-pillar-rework`); Vercel preview verified live at the branch preview URL. Production/main unchanged.
