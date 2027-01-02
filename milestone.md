# Milestones

Updated 2026-12-30 (baseline 2026-12-16 `8e7bb87`). Goal: bring the MVP to production quality.
The earlier MVP checklist lives in git history.

Items come from code inspection; issues reproduced with tests are marked accordingly. Refactoring and UI migration steps went through `agy` implementation with parallel read-only cross-review by `Codex` and `Claude`.

| Phase | Goal | Status |
|---|---|---|
| M0 | Critical defects | Done (merged in `4590aa7`) |
| M1 | Security baseline | In progress |
| M2 | Data and deployment foundation | In progress |
| M3 | Core product features | In progress |
| M3.5 | Harness, clean code, and design system (CSS Modules) | Done |
| M4 | Operations and scaling | Planned |

## M0. Critical Defects

- [x] Keep Postgres and Kafka at `replicas: 1`. Scaling Postgres shares one volume and risks corruption; scaling Kafka creates separate brokers with the same node ID.
- [x] Close the existing socket on logout or account switch.
- [x] Do not send live events to kicked or departed users; verify membership right before emitting to a room. (reproduced)
- [x] Enable a global `ValidationPipe` and restrict writable fields on profile and room updates. (reproduced)
- [x] Keep deleted messages deleted on `markAsRead`, search, and edit. (reproduced)
- [x] Remove false end-to-end encryption claims from the dashboard and landing page.
- [x] Fix the message search query that always failed on a real database. (found during work, reproduced)

**Done criteria:** Every code defect has a regression test that fails before the fix and passes after.

## M1. Security Baseline

- [x] Fix friend request status authorization. Restrict `PATCH /api/friends/request/:id` to `ACCEPTED`/`REJECTED` by the pending request's recipient with atomic conditional updates (`friends.service.ts` `updateStatus`).
- [ ] Add rate limiting to login, signup, and message sending, and enforce a maximum message length.
- [ ] Switch to short-lived access tokens with rotating refresh tokens in `httpOnly` cookies.
- [ ] Add password reset and email verification.
- [ ] Restrict allowed CORS origins and enable `helmet` and HTTPS.
- [ ] Exclude email addresses from user search results and cap result counts.
- [x] Remove `console.log` dumping participant data in `getMyChatRooms`. (`1130d26`)
- [ ] Upgrade vulnerable dependencies (`npm audit --omit=dev` reported 25) and remove the typo package `axois`.

**Done criteria:** Zero high/critical vulnerabilities (or documented exceptions), and authorization tests run in CI.

## M2. Data and Deployment Foundation

- [ ] Add an initial schema migration and disable `synchronize: true`. Existing DBs are migrated by the user.
- [ ] Define delete policies so deleting a room with messages or deleting a user account does not fail on foreign keys.
- [ ] Add a `(roomId, id)` index, fix the N+1 query on room listing, and prevent duplicate DM creation races.
- [x] Exclude `.env` files from image builds via `.dockerignore`, use `npm ci`, and run the backend as non-root.
- [ ] Shrink the backend image with a multi-stage Dockerfile.
- [x] Run an isolated demo via `make demo` and verify live chat end to end.
- [ ] Verify `make deploy` and `make k8s-demo` against a real cluster (scripts are written).
- [ ] Move runtime packages (`bcrypt`, `kafkajs`, `@nestjs/microservices`, `passport-local`) into `dependencies`.
- [x] Align secret, image, and DB environment variable names across deploy scripts and manifests.
- [ ] Add liveness probes, resource limits, and graceful shutdown (readiness probes are in place).
- [ ] Protect `main` and add lint and image-build checks to CI.

**Done criteria:** A single command deploys to an empty cluster, and migrations alone build an empty DB.

## M3. Core Product Features

- [x] Move search, edit, delete, reactions, and group settings into `DashboardPage` and remove the unrouted `ChatPage`.
- [ ] Build the file attachment UI (blocked on object storage and permission checks below).
- [ ] Fix `nextCursor` and `hasMore` bugs when loading older messages.
- [ ] Capture the reconnect cursor before subscribing to the room so catch-up cannot skip messages (`roomSync.ts`).
- [ ] Store per-user read state, reflect it in unread counts, and emit only actually updated message IDs in `messagesRead`.
- [x] Broadcast edits, deletions, and reactions in real time.
- [ ] Sync edits and deletions that happened while disconnected upon reconnect.
- [ ] Deliver new-message notifications for rooms that are not currently open.
- [ ] Store uploaded files in object storage and gate downloads behind membership checks.
- [x] Improve mobile layout and accessibility (`<768px` single-pane switching with back navigation, WCAG AA contrast, `useId()` labels, modal close buttons).

**Done criteria:** Sign-up -> DM -> attachment -> reconnect passes in Playwright E2E.

## M3.5. Harness, Clean Code, and Design System (2026-12-29)

- [x] Set up the `agy` implementer / `Codex` and `Claude` read-only parallel review harness (`agent-workflow.md`, `AGENTS.md`). (`0dd7b74`)
- [x] Backend clean-code refactor: split functions over 40 lines, remove user logging in `getMyChatRooms`, trim obvious comments, expand unit tests (17 suites / 208 tests). (`1130d26`)
- [x] Frontend refactor phase 1: split core hooks (`useChat`, `useAuth`, `useFriends`, `usePresence`), fix `usePresence` `connect` listener leak, isolate `AvatarUploadModal` `axios` boundary and object URL cleanup, expand unit tests (10 files / 51 tests). (`b761057`)
- [x] Frontend refactor phase 2: decompose 8 oversized components over 80 lines (zero oversized functions or components remaining). (`dedd027`)
- [x] Define the Modern WhatsApp Web design system (`DESIGN.md`, Light/Dark CSS variables, Anti-AI-Slop rules) and migrate all 29 frontend TSX files from Tailwind CSS to CSS Modules (`*.module.css`). (`c9d196f`, `1803c23`)
- [x] Remove legacy Tailwind/PostCSS dependencies (`tailwindcss`, `@tailwindcss/postcss`, `autoprefixer`, `postcss`) and config files (`tailwind.config.ts`, `postcss.config.js`). (`cd41927`)

**Done criteria:** `npm run typecheck`, `npm run build`, and `npm test` pass; zero Tailwind classes, raw hex colors, or hotlinked external UI images in TSX.

## M4. Operations and Scaling

- [ ] Add structured logging, request IDs, metrics (ack latency, unpublished outbox count, socket count), error tracking, and alerting.
- [ ] Move online presence to Redis and distinguish multiple browser tabs per user.
- [ ] Move Postgres, Kafka, and Redis to managed services or HA operators and rehearse backup/restore.
- [ ] Run load tests to establish target capacity, including the per-broadcast membership query cost.
- [ ] Complete README, design notes, and incident runbooks.

**Done criteria:** Terminating a pod drops zero stored messages, and a backup/restore drill is recorded.
