# AGENTS.md — chatapp agent guide

This guide is for AI coding agents that implement, verify, and open PRs in this repository.
Where the README and the code disagree, this file follows **the code and the commands actually run**.

- Baseline checkout: `main` @ `e4fd0f1` (2026-02-08, "finished mvp level, I hope"). The working tree was clean when the survey started.
- Survey date: 2026-11-30. After new commits, re-check the paths, line numbers, and verification results below.
- Labels
  - **[ran]**: confirmed by running it in this checkout
  - **[code]**: confirmed by reading code or config
  - **[unverified]**: not confirmed

---

## 1. Access restrictions (mandatory)

### 1.1 No direct DB access or manipulation

- Do not connect to any DB to read or modify it. That includes the CLI (`psql`, etc.), consoles, IDEs, connectors, and ad-hoc scripts, and it applies to local Docker, k8s, and remote DBs alike.
- The user handles manual SQL, data fixes, and **applying migrations to or rolling them back from an existing DB**. Agents do not run the TypeORM CLI (`typeorm migration:run`, etc.).
- You may write application code and migration files (`app/backend/src/migrations/`).
- Verify behavior through the HTTP (`/api/...`) and Socket.IO (`/chat` namespace) entry points and through automated tests.
- DB initialization, seeding, and migration checks happen **only inside a dedicated test DB that the test runner creates and destroys**. The repo has no such setup today (§5.3). Until it does, record DB-dependent checks as unverified.
- Scripts that need the user's confirmation before you run them:
  - `start-dev-env.sh`: removes the `pg-chatapp`, `redis`, and `kafka` containers with `docker rm -f` and starts new ones. Any existing local DB is lost.
  - `make clean`, `make k8s-deploy`, `make all`: delete or apply cluster resources.

### 1.2 Never read real `.env` files

- Do not open, search, copy, print, or `source` real environment files: `.env`, `.env.local`, `.env.production`, and so on.
  - Always exclude them when searching the repo, e.g. `grep -r ... --exclude='.env*'` or `rg ... -g '!.env*'`.
  - `.env.example` may be read. Use only the variable names, and never copy its values into docs or logs.
- **Do not run existing scripts that load a real `.env` into the shell.**
  - `deploy.sh` runs `. .env` and calls `kubectl create secret --from-env-file=.env`.
  - The `Makefile` targets `check-env`, `k8s-deploy`, and `all` assume `.env` exists.
- Some code paths load `.env` **implicitly** [code]:
  - `ConfigModule.forRoot()` in `app/backend/src/app.module.ts` loads `.env` from the current working directory by default. Running the backend server, or a test that imports `AppModule` (`test/app.e2e-spec.ts`), from a directory that holds a real `.env` pulls its values into the process.
  - `app/backend/src/data-source.ts` begins with `import 'dotenv/config'`. Do not run the TypeORM CLI against it.
  - Before running these entry points, make sure a real `.env` cannot be loaded (for example `ignoreEnvFile` in tests), and use only pre-injected environment variables or test values. If that is not possible, do not run them; record the check as unverified.
- Get the variable names you need from `.env.example`, the config code, and the `k8s/` manifests (§4). When a setting is missing, record **only the variable name and the affected checks**. Never print values or the full environment (`env`, `printenv`).
- Be careful with the backend Docker image. `app/backend/Dockerfile` copies the repo root with `COPY . .` and there is no `.dockerignore` [code], so a real `.env` at the root ends up inside the image. Talk to the user before building or deploying images.

### 1.3 Other working rules

- Preserve the user's existing changes. Run `git status --short` before you start, and never revert changes you did not make.
- Some builds modify tracked files. `npm run build -w @chatapp/common-types` changes the tracked `packages/common-types/tsconfig.tsbuildinfo` [ran]. Do not commit that change unless it is intended.
- `npm run lint -w backend` runs `eslint --fix` and modifies files. To check without modifying, use `cd app/backend && npx eslint "src/**/*.ts"`.
- Commit, push, or open PRs only when the task asks for it. The exception is the local commit in step 2 of the implementation and cross-review workflow (§8), which is part of that workflow.

---

## 2. Repository layout and entry points

This is an npm workspaces monorepo. The root `package.json` `workspaces` are `app/frontend`, `app/backend`, and `packages/common-types`.
Pass the **package name** to `-w`: `frontend`, `backend`, or `@chatapp/common-types`.

| Workspace | Package name | Actual entry point | Notes |
|---|---|---|---|
| Frontend `app/frontend` | `frontend` | `index.html` → `/main.tsx` → `App.tsx` | Entry files live at the workspace root, not in `src/`. React 19, Vite 5, Tailwind 4, react-router 7. Routes: `/`, `/login`, `/signup`, `/dashboard` |
| Backend `app/backend` | `backend` | `src/main.ts` → `src/app.module.ts` | NestJS 11. Global prefix `api`. Listens on `PORT` (default 3000). The Kafka microservice is attached to the same process. Build output is `dist/main.js` |
| Shared types `packages/common-types` | `@chatapp/common-types` | `src/index.ts` (`src/user.ts`) | `User` type. The frontend references the source directly through tsconfig `paths` |

The README says the backend is "Fastify"; it is actually NestJS on the Express platform.

Backend modules (`app/backend/src/`)

| Path | Responsibility |
|---|---|
| `auth/` | Local signup, local login (passport-local), JWT issuing (payload `{ sub, email }`, expires in 1 day). HTTP guard `jwt-auth-guard.ts`, WS guard `ws-jwt-guard.ts` |
| `users/` | Profile, search, avatar, settings, account deletion |
| `friends/` | Friend requests, accept/reject, list, remove |
| `chat-rooms/` | Room create/read/update/delete, join/leave, invite, kick, role change. Entities `ChatRoom`, `RoomParticipant` |
| `messages/` | History (cursor pagination), search (full-text migration), edit/delete, reactions, file upload |
| `chat/` | Socket.IO gateway (`chat.gateway.ts`), Kafka consumer (`chat.controller.ts`), Redis sessions (`chat.service.ts`) |
| `migrations/` | A single migration, `1769880836523-AddMessageSerachVector.ts` |

Infrastructure files

| File | Contents |
|---|---|
| `app/backend/Dockerfile` | `node:20-alpine`, copies the whole root → `npm install` → `nest build` → `npm run start:prod` |
| `app/frontend/Dockerfile` | Build stage + `nginx:alpine`. `nginx.conf` proxies `/api/` and `/socket.io/` to `backend-service:3000` |
| `k8s/*.yaml` | backend, frontend (LoadBalancer :80), postgres (1Gi PVC), kafka (single-node KRaft), redis (replicas 3), configmap `app-config` |
| `Makefile` | `build`, `k8s-deploy`, `all`, `clean`, `restart-backend` |
| `deploy.sh` | Loads `.env`, builds images, creates a secret, deploys. **Do not run** (§1.2) |
| `start-dev-env.sh` | Local Postgres 15, Redis, and Kafka containers plus topic creation. **Needs user confirmation** (§1.1) |
| `local_build/` | Stale scripts. `run_backend.sh` runs a nonexistent `dist/index.js` |
| `.github/workflows/main.yml` | `npm install` → `npm test` on Node 16. No real tests run (§5) |

---

## 3. Core flows

### 3.1 Authentication [code]

1. Local signup is `POST /api/auth/register` with `username`, `email`, and `password`. Local login is `POST /api/auth/login`. Both return `{ accessToken, user }` with the password hash omitted.
2. The frontend stores the token in `localStorage.jwtToken`.
   - HTTP: the axios interceptor (`src/lib/axios.ts`) adds `Authorization: Bearer`.
   - Socket.IO: `initSocketAuth()` (`src/lib/socket.ts`) puts the token in `handshake.auth.token`.
3. HTTP protection
   - The `users`, `friends`, and `chat-rooms` controllers apply `JwtAuthGuard` at class level.
   - **The `messages` controller has no guard**, yet its `search`, `edit`, `delete`, `reactions`, and `upload` handlers read `req.user.id`.
4. Socket.IO authentication
   - `handleConnection` verifies the JWT and disconnects on failure.
   - `sendMessage` additionally has `WsJwtGuard`.

### 3.2 Chat rooms and membership [code]

- Room permission checks are scattered across `ChatRoomService`.
  - Only the creator can delete or update a room.
  - Only admins can kick members or change roles (`ForbiddenException`).
- **Paths with no membership check:**
  - `GET /api/chat-rooms/:id`: the controller does not pass `requesterId` (`chat-room.controller.ts:36-37`).
  - `POST /api/chat-rooms/:id/invite`: the inviter's membership is not checked.
  - `GET /api/messages?roomId=`: no authentication and no membership check.
  - Socket `joinRoom`: any `roomId` can be joined.
  - Socket `sendMessage`, `typing`, `markAsRead`: the sender's membership is not checked.
- Endpoints the frontend calls that do not exist in the backend:
  - `POST /chat-rooms/dm` (the `findOrCreateDMRoom` service method exists)
  - `POST /chat-rooms/:id/participants`

### 3.3 Message send order: publish → broadcast → DB save [code]

`ChatGateway.handleMessage` (`app/backend/src/chat/chat.gateway.ts:111-143`)

1. The client sends `socket.emit('sendMessage', { roomId, content })` (`useChat.ts`).
2. **Kafka publish**: `kafkaClient.emit('chat.send', { roomId, content, senderId, senderEmail })` (`:127`). The result is not awaited (fire-and-forget).
3. **Broadcast**: immediately afterwards, `server.to('room-<roomId>').emit('newMessage', tempMessage)` (`:142`). `tempMessage` has **no DB id**, and its `createdAt` is the server time. It is broadcast whether or not the save succeeds.
4. **DB save**: `ChatController`, in the same backend process, receives the event through `@EventPattern('chat.send')` (`chat.controller.ts:11`). `MessageService.saveMessage(content, roomId, senderId)` then INSERTs into Postgres.
5. Once the save finishes, no ACK or id is sent back to the client.

Consequences of this order:

- If Kafka or the consumer fails, a message that appeared on screen is gone after a refresh.
- Retries can store duplicates, because there is no dedup key (client message id).
- `markAsRead` takes `messageIds` (`:186`). Real-time messages have no id, so they cannot be marked read until history is reloaded.

### 3.4 History loading [code]

- When a room is selected, the frontend sends `socket.emit('joinRoom', roomId)` and then calls `chatApi.getMessages(roomId)` (`useChat.ts:75-79`).
- Request: `GET /api/messages?roomId=&cursor=&limit=`
- Handler: `MessageService.getMessagesByRoom`
  - Reads up to `limit` (default 20) messages with `status != DELETED` from Postgres, ordered by `createdAt DESC`.
  - Returns them reversed. `nextCursor` is the id of the oldest message.
- Redis is not used for history. `ChatService.saveMessage` / `getMessages` (`chat.service.ts:47`, `:70`) implement a Redis list cache, but nothing calls them.
- There is no logic to catch up on missed messages after a reconnect. Re-selecting a room just fetches history again.

### 3.5 Roles of Kafka, Redis, and PostgreSQL [code]

| Component | Actual use | Caveats |
|---|---|---|
| Kafka | A single `chat.send` topic. The producer (gateway) and consumer (`ChatController`) live in **the same backend process** | Consumer group `chat-consumer-group` (`main.ts`); client-side group `chat-producer-group` (`chat.module.ts`). The `chat.message.create` topic created by `start-dev-env.sh` is unused in code |
| Redis | On connect, `SET user:session:<userId> <socketId> EX 86400`; on disconnect, `DEL` | Nothing reads it (`getSocketId` is never called). Online presence lives in the gateway's in-memory `connectedUsers` Map (`chat.gateway.ts:32`). In k8s, 3 replicas with no replication config mean each instance holds different data |
| PostgreSQL | Stores all entities | `synchronize: true` at `app.module.ts:26` makes the app change the schema on startup. Switch to migrations only after agreeing with the user, and the user applies them (§1.1) |

Socket.IO events (namespace `/chat`)

| Direction | Events |
|---|---|
| Client → server | `joinRoom` (roomId), `leaveRoom`, `sendMessage` ({roomId, content}), `getOnlineUsers` (ack), `typing` ({roomId, isTyping}), `markAsRead` ({roomId, messageIds}) |
| Server → client | `newMessage`, `userStatus`, `messagesDelivered`, `userTyping`, `messagesRead` |

The frontend also subscribes to `messagesDeleted`, but no server code emitting it was found.

Socket.IO rooms and `connectedUsers` live in process memory, and there is no Redis adapter. With 2 or more backend replicas, users connected to another pod receive neither messages nor presence updates.

### 3.6 How `/api` and `/socket.io/` are wired per run mode [code]

The frontend always calls its own origin.

- HTTP: axios `baseURL: "/api"`
- Socket: `io(window.location.origin + "/chat", { transports: ["websocket"] })`, using the default path `/socket.io/`
- `VITE_API_URL` is passed as build args by the Dockerfile and `deploy.sh`, but the frontend code never reads `import.meta.env`.

| Run mode | `/api/*` | `/socket.io/*` (WebSocket) | What to check when reproducing |
|---|---|---|---|
| **k8s deploy** (`frontend-service` :80 → nginx) | nginx `location /api/` → `http://backend-service:3000`. The prefix is kept, so it matches Nest's `/api/...` | nginx `location /socket.io/` → `backend-service:3000`, with Upgrade headers set | HTTP and WebSocket requests use the frontend origin. |
| **Local dev** (Vite :5173 + `nest start --watch` :3000) | `vite.config.ts` proxies `/api` → `http://localhost:3000`. Works | **No proxy is configured.** The socket connects to `ws://localhost:5173/socket.io/` and never reaches the backend, so chat, presence, and typing are expected to fail | Needs `'/socket.io': { target: 'http://localhost:3000', ws: true }` in the Vite proxy [unverified: servers were not started]. |
| **Built frontend on another static server** (`local_build/serve_static.py`) | No proxy, so `/api` hits the static server. Does not work | Same, does not work | Do not use this path |

Backend CORS: HTTP uses `origin: true, credentials: true`; the gateway uses `origin: '*'`.

---

## 4. Environment variables (names only)

Values are never recorded. The table is keyed on the names the code actually reads.

| Name read by code | Where | `.env.example` | k8s source |
|---|---|---|---|
| `PORT` | `main.ts` (default 3000) | missing (only `BACKEND_PORT`) | missing (configmap has only `BACKEND_PORT`) → runs on the default 3000 |
| `DB_HOST`, `DB_PORT` | `app.module.ts`, `data-source.ts` | present | configmap |
| `DB_USERNAME`, `DB_DATABASE` | `app.module.ts` | **missing** (only `DB_USER`, `DB_NAME`) | **missing** (postgres reads `DB_USER`, `DB_NAME` from the secret) → the app tries the defaults `chatapp_user` / `chatapp_db` |
| `DB_PASSWORD` | `app.module.ts`, `data-source.ts` | present | secret `app-secrets` |
| `DB_USER`, `DB_NAME` | `data-source.ts`, postgres manifest | present | secret `app-secrets` |
| `JWT_SECRET` | `auth.module.ts`, `jwt.strategy.ts` (throws at startup if missing), `ws-jwt-guard.ts`, `chat.gateway.ts` | **missing** (only `JWT_SECRET_KEY`) | secret [unverified] |
| `KAFKA_BROKERS` | `main.ts`, `chat.module.ts` (default `localhost:9092`) | **missing** | configmap |
| `REDIS_HOST`, `REDIS_PORT` | `chat.service.ts` (default `localhost:6379`) | **missing** | configmap |

Secret names also disagree:

- The manifests reference `app-secrets`.
- The `Makefile` applies `k8s/secret.yaml`, which is git-ignored.
- `deploy.sh` creates `backend-secret`.

Image names disagree too:

- The manifests use `backend-image:latest` and `frontend-image:latest`.
- `deploy.sh` builds with the same names as the manifests.
- The `Makefile` builds `backend:latest` and `frontend:latest`.

---

## 5. Running and verifying

### 5.1 Commands (from `package.json`)

```bash
# Install (from the repo root, using the lockfile)
npm ci

# Build
npm run build -w @chatapp/common-types   # tsc; modifies the tracked tsconfig.tsbuildinfo
npm run build -w backend                 # nest build → app/backend/dist/main.js
npm run build -w frontend                # vite build → app/frontend/dist/ (no type checking)

# Backend unit tests (jest, rootDir=src, *.spec.ts)
npm test -w backend                      # = jest
npm run test:cov -w backend

# Lint (check only; `npm run lint` uses --fix and modifies files)
cd app/backend && npx eslint "src/**/*.ts"

# Frontend type check (no dedicated script)
cd app/frontend && npx tsc --noEmit -p .

# Dev servers (the README's `npm run dev -w ...` scripts do not exist)
npm run start:dev -w backend             # nest start --watch, :3000. Needs Postgres, Kafka, Redis; read the .env caveats in §1.2 first
npm run start -w frontend                # vite, :5173
```

- The root `npm test` is `echo 'Just a place holder for tests' && exit 0`. The frontend `test` script is also just an echo.
- **CI (`.github/workflows/main.yml`) runs only the root `npm test`, so no real tests execute.** It also uses Node 16 and `actions/*@v2`, while local development here uses Node 22 and the Dockerfiles use Node 20.
- `npm run test:e2e -w backend` boots the whole `AppModule`, which pulls in a real Postgres, Kafka, Redis, and a `.env` load. Do not run it until the dedicated test DB setup (§5.3) exists.

### 5.2 Results from this survey (2026-11-30, Node v22.22.1, npm 9.2.0) [ran]

These results describe the original survey checkout. The local signup change fixes the `SignUpForm` field mismatch and adds the Jest mapping for `src/...` imports.

| Command | Result |
|---|---|
| `npm ci` | Success (861 packages) |
| `npm run build -w @chatapp/common-types` | Success. It modified `packages/common-types/tsconfig.tsbuildinfo`; that change was reverted |
| `npm run build -w backend` | Success (exit 0, `dist/main.js` produced) |
| `npm run build -w frontend` | Success (exit 0). Warning that caniuse-lite is outdated |
| `cd app/frontend && npx tsc --noEmit -p .` | Fails with 18 errors: 16 × TS6305 (common-types project reference build state), `onStart` prop missing on `LandingPage` in `App.tsx` (TS2741), unknown `pass` property on `RegisterRequest` in `SignUpForm.tsx` (TS2353) |
| `cd app/backend && npx jest` | **Fails: 6 suites failed / 2 passed; 7 tests failed / 28 passed** |
| `cd app/backend && npx eslint "src/**/*.ts"` | 1354 problems (1312 errors, 42 warnings; 1187 fixable with `--fix`). Mostly prettier formatting [unverified] |
| `npm test` (root) | Placeholder echo, exit 0 |

jest failure causes, per suite

| Suite | Cause |
|---|---|
| `chat/chat.gateway.spec.ts`, `auth/auth.controller.spec.ts`, `auth/auth.service.spec.ts` | `Cannot find module 'src/...'`. The code imports with absolute `src/...` paths (tsconfig `baseUrl: "./"`), but the jest config has no `moduleNameMapper` or `modulePaths` |
| `chat/chat.service.spec.ts` | DI failure: the `KAFKA_SERVICE` provider is not mocked |
| `friends/friends.controller.spec.ts` | DI failure: the `FriendRepository` provider is not mocked |
| `friends/friends.service.spec.ts` | 5 expectation mismatches (e.g. expected `1`, received an array). Decide whether the test or the implementation is correct |
| Passing | `app.controller.spec.ts`, `users.service.spec.ts` |

Not verified [unverified]

- Starting the backend server and HTTP / Socket.IO behavior (needs Postgres, Kafka, Redis, and secrets, all restricted by §1)
- e2e tests and applying migrations
- Docker image builds
  - The frontend Dockerfile runs `npm install` without copying the root `package.json`, so dependencies may not get installed.
  - The backend Dockerfile has the `.env` inclusion risk from §1.2.
- k8s deployment
- Serving uploaded files: uploads are saved under `./uploads/...`, but no Nest static-serving setup was found

### 5.3 Test DB principles (to be built)

- Tests that need a DB use a dedicated DB the runner starts and destroys, e.g. Testcontainers, or a CI `services: postgres` with a fresh schema per test run.
- Connection settings come from test-only values in test code or CI config, never from a real `.env` (use `ignoreEnvFile` or similar).
- Migration checks (up/down) run only inside this dedicated DB.

---

## 6. Clean code rules

**Naming**

- Use names that reveal the role. Function names describe the action (`saveMessage`, `broadcastToRoom`, `assertRoomMember`).
- Say whose ID it is: `roomId`, `senderId`, `messageId`, `targetUserId`. Avoid ambiguous names such as `id` or `userId1` in new code.
- Convert the JWT payload's `sub` to `userId: number` once, at the boundary. `JwtPayload.sub` is typed `string` but actually carries a numeric id.

**Single responsibility**

- Keep each function and module focused on one responsibility.
- NestJS controllers and gateways only parse input, extract the authenticated user, and send responses or events. Room permissions and persistence rules belong in the existing services (`ChatRoomService`, `MessageService`).
- In React, split responsibilities like this:
  - UI: `components/`, `pages/`
  - State: `features/*/hooks`
  - API calls: `features/*/api`, `lib/axios.ts`, `lib/socket.ts`
  - Components do not call axios or the socket directly.

**Reusing policies**

- Keep each policy in one place and reuse it. For example, room membership checks for HTTP (`GET /api/messages`, `GET /api/chat-rooms/:id`) and Socket.IO (`joinRoom`, `sendMessage`, `typing`, `markAsRead`) go through the same service method.
- Abstract only once real duplication or a shared responsibility exists. Do not abstract ahead of time.

**Input validation and error handling**

- Validate HTTP and Socket.IO input at runtime.
  - There is currently no global `ValidationPipe`, so the class-validator DTOs are not actually enforced.
  - Socket payloads have type annotations only, with no validation.
- After validation, use narrow types internally.
- Handle failure conditions first (early return / throw) to reduce nesting.
- Do not swallow errors; propagate them so the caller can handle them.
  - HTTP: Nest exceptions
  - Socket: ack responses or `WsException`
- Do not hide errors behind `console.log`. Never log tokens, passwords, or whole user objects (`sendMessage` and others currently log the user payload).

**Side effects and comments**

- Side effects such as DB writes, Kafka publishes, and socket broadcasts must be visible in function names and call order, e.g. `persistMessage` → `broadcastMessage` → `ack`.
- Comments explain design decisions and constraints, not what the code does.

**Change scope**

- Limit changes to the code the task needs. Ship bulk formatting (`eslint --fix`) as a separate PR.
- Preserve existing behavior, and test changed flows on both the success and failure paths.

---

## 7. Work order and definition of done

### 7.1 Recommended PR order

1. **Reproducible build and tests, real CI** (first PR)
   - Make `npm ci` → all three workspace builds → `npm test -w backend` pass on a clean checkout.
     - Fix jest path mapping for `src/...` imports.
     - Add the missing provider mocks (`KAFKA_SERVICE`, `FriendRepository`).
     - Resolve the `friends.service.spec.ts` expectations, and explain in the PR whether the test or the implementation was the reference.
   - Make the root `npm test` call the real tests.
   - Move CI to Node 20+, current `actions/checkout` / `setup-node`, and `npm ci`, and add a build step.
   - If feasible, add the frontend `tsc --noEmit`. That requires fixing the 2 TS errors and the project reference issue.
   - Do not add DB-dependent e2e tests to CI in this PR.
2. **Room membership checks**: apply one shared membership policy to the paths in §3.2, and add an auth guard to the `messages` controller. Test member, non-member, and unauthenticated cases.
3. **ACK after DB save**: broadcast only after the save succeeds, and return the `messageId` to the sender via ack. Decide here whether to keep Kafka, and record the reasoning in the PR.
4. **Dedup on retry**: use a client-generated message id (idempotency key) to prevent duplicate saves. If the schema changes, write only the migration file and hand applying it to the user.
5. **Reconnect sync**: on reconnect, fetch messages after the last received `messageId`. Fix the local-dev Vite `/socket.io` proxy (§3.6) at the same time.

The user applies all DB migrations and verifies deployments, per §1.

### 7.2 Definition of done

- Automated tests covering the changed flow's success and failure paths are added or updated, and they pass.
- On a clean checkout, `npm ci`, all three workspace builds, and `npm test -w backend` pass. Anything that was already broken is called out in the PR.
- No real `.env` was opened, and no DB was accessed directly.
- No unintended tracked-file changes (e.g. `tsconfig.tsbuildinfo`) are committed.

### 7.3 What the PR description must include

```markdown
## Why
## What changed
## Commands run and results
- `npm ci` → success
- `npm test -w backend` → N passed / M failed (failure causes)
## Not verified
- e.g. real Socket.IO connection (needs Kafka/Redis; requires user confirmation)
## Blocked by environment (if any)
- Required variable names or services: `JWT_SECRET`, Postgres test DB
- Affected checks: e2e, server startup
```

---

## 8. Implementation and cross-review

Roles are fixed: **Codex is always the implementer** and **Claude is always the reviewer**. Claude never implements or fixes code in this workflow; Codex owns every change, commit, and the final report.

1. Before starting, Codex records the base commit (`git rev-parse HEAD`) and `git status --short`.
   If on `main`, Codex creates a work branch first. Nothing is pushed as part of this workflow.
2. Codex implements the change and runs the relevant tests. It stages only the files it changed
   (by explicit path, never `git add -A` / `git commit -a`) and commits them.
3. Codex runs a review-only Claude session, passing the completion criteria (the task's own criteria
   plus §7.2) and the diff against the base commit on stdin. Tools that can modify files are disabled:

   ```bash
   git diff <base>..HEAD | claude -p \
     --disallowedTools "Edit Write NotebookEdit Bash" \
     "Review this diff against the completion criteria below. Review only; do not modify files.
      Do not read .env files or connect to any database. <completion criteria>"
   ```

   If the call fails or times out, Codex does not skip the review; it reports the review as unverified.
4. Codex checks each finding against the code and tests. Confirmed findings are fixed by Codex in a
   separate commit; rejected findings are kept with the reason.
5. Codex re-runs the tests and reports to the user: each finding (fixed / rejected with reason),
   the fix commits, and the test results.

Neither agent reads `.env` files or connects to a DB directly (§1). Claude Code loads `CLAUDE.md`, not
`AGENTS.md`, so the reviewer does not see these rules on its own. Codex must state them in the review
prompt as shown above. A root `CLAUDE.md` that imports `@AGENTS.md` and deny rules such as
`Read(./.env*)` in `.claude/settings.json` would enforce them as well; neither exists yet, and adding
them needs the user's approval.
