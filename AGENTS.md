# AGENTS.md — chatapp agent guide

This guide is for AI coding agents that implement, verify, and open PRs in this repository.
Where the README and the code disagree, this file follows **the code and the commands actually run**.

- Baseline checkout: `main` @ `e4fd0f1` (2026-02-08, "finished mvp level, I hope"). The working tree was clean when the survey started.
- Survey date: 2026-11-30. Sections 1.1, 2, 3, 5, and 7.1 were re-checked on 2026-12-12 against `fix/local-signup` (after `f4374f3`). After new commits, re-check the paths, line numbers, and verification results below.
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
- DB initialization, seeding, and migration checks happen **only inside a dedicated test DB that the test runner creates and destroys**. The integration suite (§5.3) is that setup. When it cannot run (e.g. no Docker), record DB-dependent checks as unverified.
- Scripts that need the user's confirmation before you run them:
  - `start-dev-env.sh`: removes the `pg-chatapp`, `redis`, and `kafka` containers with `docker rm -f` and starts new ones. Any existing local DB is lost.
  - `make deploy`, `make restart`, `make undeploy`: change whatever cluster the current context points to.
- `make demo` and `make k8s-demo` use their own throwaway databases with no `.env`. Agents may run them, and check them only through the app (`make demo-check`).

### 1.2 Never read real `.env` files

- Do not open, search, copy, print, or `source` real environment files: `.env`, `.env.local`, `.env.production`, and so on.
  - Always exclude them when searching the repo, e.g. `grep -r ... --exclude='.env*'` or `rg ... -g '!.env*'`.
  - `.env.example` may be read. Use only the variable names, and never copy its values into docs or logs.
- **Do not run existing scripts that load a real `.env` into the shell.**
  - `make deploy` (also `deploy.sh`, `scripts/k8s-deploy.sh deploy`) reads four keys from `.env` into a cluster secret.
- Some code paths load `.env` **implicitly** [code]:
  - `ConfigModule.forRoot()` in `app/backend/src/app.module.ts` loads `.env` from the current working directory by default. Running the backend server, or a test that imports `AppModule` (`test/app.e2e-spec.ts`), from a directory that holds a real `.env` pulls its values into the process.
  - `app/backend/src/data-source.ts` begins with `import 'dotenv/config'`. Do not run the TypeORM CLI against it.
  - Before running these entry points, make sure a real `.env` cannot be loaded (for example `ignoreEnvFile` in tests), and use only pre-injected environment variables or test values. If that is not possible, do not run them; record the check as unverified.
- Get the variable names you need from `.env.example`, the config code, and the `k8s/` manifests (§4). When a setting is missing, record **only the variable name and the affected checks**. Never print values or the full environment (`env`, `printenv`).
- `.dockerignore` keeps `.env` files and `k8s/secret.yaml` out of image builds. Do not weaken it. Talk to the user before pushing or deploying images.

### 1.3 Other working rules

- Preserve the user's existing changes. Run `git status --short` before you start, and never revert changes you did not make.
- Some builds modify tracked files. `npm run build -w @chatapp/common-types` changes the tracked `packages/common-types/tsconfig.tsbuildinfo` [ran]. Do not commit that change unless it is intended.
- `npm run lint -w backend` runs `eslint --fix` and modifies files. To check without modifying, use `cd app/backend && npx eslint "src/**/*.ts"`.
- Commit, push, or open PRs only when the user explicitly asks for or approves it.

---

## 2. Repository layout and entry points

This is an npm workspaces monorepo. The root `package.json` `workspaces` are `app/frontend`, `app/backend`, and `packages/common-types`.
Pass the **package name** to `-w`: `frontend`, `backend`, or `@chatapp/common-types`.

| Workspace | Package name | Actual entry point | Notes |
|---|---|---|---|
| Frontend `app/frontend` | `frontend` | `index.html` → `/main.tsx` → `App.tsx` | Entry files live at the workspace root, not in `src/`. React 19, Vite 5, CSS Modules, react-router 7. Routes: `/`, `/login`, `/signup`, `/dashboard` |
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
| `messages/` | Persistence with idempotency (`persistMessage`), history (cursor pagination) and reconnect catch-up (`after`), outbox queries, Kafka publisher and outbox relay (`message-event.publisher.ts`), search, edit/delete, reactions, file upload |
| `chat/` | Socket.IO gateway (`chat.gateway.ts`), Kafka consumer (`chat.controller.ts`), topic and consumer group (`chat-events.ts`), Redis sessions (`chat.service.ts`) |
| `migrations/` | `1769880836523-AddMessageSerachVector.ts`, `1796256000000-AddMessageDeliveryColumns.ts` (`client_message_id`, `published_at`) |

Infrastructure files

| File | Contents |
|---|---|
| `app/backend/Dockerfile` | `node:20-alpine`, `npm ci` → `nest build` → `node dist/main` as user `node`. Dev dependencies stay because runtime packages are listed there |
| `app/frontend/Dockerfile` | Build stage + `nginx:alpine`. `nginx.conf` proxies `/api/` and `/socket.io/` to `backend-service:3000` |
| `k8s/*.yaml` | backend, frontend (LoadBalancer :80), postgres (1Gi PVC), kafka (single-node KRaft), redis (replicas 3), configmap `app-config` |
| `Makefile` | `make` lists targets: demo, Kubernetes, development |
| `demo/` | `compose.yaml` (standalone demo stack) and `check.mjs` (end-to-end check run inside the backend image) |
| `scripts/` | `k8s-deploy.sh` (images, secret, infra, Kafka topic, rollout, check) and `docker-config.sh` (bypasses a missing Docker credential helper) |
| `deploy.sh` | Alias for `make deploy`. **Do not run** (§1.2) |
| `start-dev-env.sh` | Local Postgres 15, Redis, and Kafka containers plus topic creation. **Needs user confirmation** (§1.1) |
| `local_build/` | Stale scripts. `run_backend.sh` runs a nonexistent `dist/index.js` |
| `.github/workflows/main.yml` | `npm ci` → build → `npm test` → typecheck on Node 20, plus a Testcontainers integration job (§5.1) |

---

## 3. Core flows

### 3.1 Authentication [code]

1. Local signup is `POST /api/auth/register` with `username`, `email`, and `password`. Local login is `POST /api/auth/login`. Both return `{ accessToken, user }` with the password hash omitted (`User.passwordHash` is `select: false`).
2. The frontend stores the token in `localStorage.jwtToken`.
   - HTTP: the axios interceptor (`src/lib/axios.ts`) adds `Authorization: Bearer`.
   - Socket.IO: `initSocketAuth()` (`src/lib/socket.ts`) puts the token in `handshake.auth.token`.
3. HTTP protection: the `users`, `friends`, `chat-rooms`, and `messages` controllers apply `JwtAuthGuard` at class level.
4. Socket.IO authentication
   - `handleConnection` verifies the JWT, disconnects on failure, and attaches the payload to `client.data.user` **before any await**. Nest dispatches socket events without awaiting `handleConnection`, and the client emits `joinRoom` as soon as it sees `connect`, so anything awaited first would race it.
   - The Redis session write that follows is best-effort: a Redis failure is logged and the socket stays connected.
   - `sendMessage` additionally has `WsJwtGuard`, which re-verifies the token and sets `client.data.user` itself.

### 3.2 Chat rooms and membership [code]

- One membership policy: `ChatRoomService.isRoomMember` / `assertRoomMember`. It is applied to `GET /api/chat-rooms/:id`, `POST /api/chat-rooms/:id/invite` (inviter), `GET /api/messages`, message create/upload/edit/delete/reactions, and the socket events `joinRoom`, `sendMessage`, `typing`, `markAsRead` (the gateway wraps it as a `WsException`).
- Every emit to a room goes through `ChatGateway.emitToRoomMembers`, which first removes sockets whose user is no longer a member. HTTP leave/kick does not touch sockets itself. If the membership query fails, nothing is sent.
- Only the creator can delete or update a room. `PATCH /api/chat-rooms/:id` accepts only `name` and `description`. Only admins can kick members or change roles (`ForbiddenException`).
- `POST /api/chat-rooms/dm` exists (`findOrCreateDMRoom`).
- `leaveRoom` (socket) does not check membership; it only leaves the Socket.IO room.

### 3.3 Message send order: persist → publish → ack [code]

`ChatGateway.handleMessage` (`app/backend/src/chat/chat.gateway.ts`)

1. The client calls `sendMessageWithAck` (`features/chat/api/chatSocket.ts`) with `{ roomId, content, clientMessageId }`. `clientMessageId` is a v4 UUID built from `crypto.getRandomValues` (`lib/messages.ts`; `randomUUID` is unavailable over plain HTTP). On a 5 s ack timeout or a `retryable` error it resends with the same id, up to 3 attempts.
2. The gateway validates the user, `roomId`, `content`, and `clientMessageId`, then checks membership.
3. **DB save**: `MessageService.persistMessage` INSERTs the row. If `(senderId, clientMessageId)` already exists (a retry, or a concurrent retry that hit the unique index), it returns the stored row with `created: false`; reusing the id for another room is a `ConflictException`.
4. **Publish** (only when `created`): `MessageEventPublisher.publish` emits the stored message to Kafka topic `chat.message.create` (key = roomId), not awaited. On success it sets `published_at`. On failure the gateway broadcasts to this instance's sockets immediately.
5. **Ack**: `{ ok: true, message }` with the DB id. Failures are returned in the ack, never thrown: `{ ok: false, error, retryable }`. Validation and membership errors are not retryable; save failures are.
6. **Broadcast**: every backend instance consumes the topic (`ChatController`) and emits `newMessage` to `room-<roomId>` on its own sockets.
7. **Outbox relay**: every 10 s each instance re-publishes rows with `published_at IS NULL` created between 15 min and 5 s ago (`message-event.publisher.ts`). This covers a lost publish or a crash after INSERT.

Consequences:

- Storage is durable once the ack says `ok`. Live delivery is best-effort with bounded retries: the relay only re-publishes rows created 5 s–15 min ago, and a new consumer group starts at the latest offset. A message whose event is never published (e.g. every instance down for over 15 min after the INSERT) or is published before an instance's consumer joins does not arrive live; it appears through history or reconnect catch-up.
- Live events can repeat: the sender gets its message twice (ack + broadcast) and relays can publish again. The client merges by DB id (`mergeMessages`).
- The client appends messages in arrival order without sorting by id, so near-simultaneous messages can appear in a different order than history until the room is reloaded.
- Messages carry ids, so `markAsRead` works on live messages.
- `messagesDelivered` is emitted on every `joinRoom` and the client marks every `sent` message in the room as delivered. `deliveredAt` is not persisted (`markAsDelivered` is never called).
- `POST /api/messages` (HTTP create) and `POST /api/messages/upload` do not publish in the request path. Their rows keep `published_at` NULL, so the outbox relay publishes them about 5–15 s later and every instance broadcasts `newMessage` then. The frontend does not use HTTP create for chat.

**Edits, deletions, and reactions** go over HTTP (`PATCH` / `DELETE /api/messages/:id`, `POST /api/messages/:id/reactions`). After saving, the controller publishes `{ type: 'message.changed', messageId, roomId }` on the same topic and key, not awaited. Each instance then reads the current row (`getMessageChange`) and emits `messageUpdated` (`{ id, roomId, content, deleted, reactions }`; content is empty when deleted).

- Changes have no outbox. If the publish fails, or a client is disconnected at the time, that client keeps the old state until it opens the room again; reconnect catch-up only fetches newer messages.
- The author's own screen is updated from the HTTP response, so it does not depend on Kafka.
- Search computes `to_tsvector` from `content` and also matches substrings (needed for Korean). It does not use the `search_vector` column, whose trigger exists only where the migrations ran. No index backs it yet.
- Uploads work over the API but the UI does not offer them: nothing serves `/uploads` (§5.2).

### 3.4 History loading and reconnect sync [code]

- Room selection and reconnects both go through `syncRoom` (`features/chat/lib/roomSync.ts`): first `joinRoom` with ack, then fetch. Messages stored after the join ack normally arrive live, so the fetch covers what came before. Live delivery is best-effort (§3.3); anything it misses is picked up only by the next sync (reconnect or re-selecting the room).
  - Initial: `GET /api/messages?roomId=&limit=20`. Ordered by `createdAt DESC`, returned oldest first. `cursor` filters `id < cursor`, but `nextCursor` is computed after the in-place `reverse()`, so it is the page's **newest** id, not the oldest; "load more" therefore refetches the same page minus one message [code, pre-existing since `e4fd0f1`].
  - Catch-up on reconnect: `GET /api/messages?roomId=&after=<latest known id>` returns newer messages, oldest first, with `hasMore`; the client pages until done.
  - If `joinRoom` fails, history is still loaded and the subscription is retried on the next reconnect.
- Results are applied only while the same room view is current (`RoomView.seq`), so late responses never land in another room.
- Redis is not used for history. `ChatService.saveMessage` / `getMessages` / `getSocketId` exist but nothing calls them.
- `useChat` returns `hasMore: !nextCursor`, which is inverted, and `loadMoreMessages`; no component uses either.

### 3.5 Roles of Kafka, Redis, and PostgreSQL [code]

| Component | Actual use | Caveats |
|---|---|---|
| Kafka | Topic `chat.message.create` carries stored messages and change notices for fan-out to every instance | Each process joins its own consumer group, `chat-broadcast-<hostname>-<random>` (`chat-events.ts`), so every instance receives every event; a new group starts at the latest offset. Restarts leave old groups behind in the broker. `start-dev-env.sh` creates the topic; the k8s manifest relies on broker auto-creation [unverified] |
| Redis | On connect, `SET user:session:<userId> <socketId> EX 86400` (best-effort); on disconnect, `DEL` | Nothing reads it. Online presence lives in the gateway's in-memory `connectedUsers` Map. In k8s, 3 replicas with no replication config mean each instance holds different data |
| PostgreSQL | Stores all entities; `messages.published_at` doubles as the outbox marker | `synchronize: true` in `app.module.ts` makes the app change the schema on startup. Migration `1796256000000-AddMessageDeliveryColumns.ts` adds `client_message_id`, `published_at`, and their indexes for databases managed by migrations; the user applies it (§1.1) |

Socket.IO events (namespace `/chat`)

| Direction | Events |
|---|---|
| Client → server | `joinRoom` (roomId, ack `{ ok, roomId \| error }`), `leaveRoom`, `sendMessage` ({roomId, content, clientMessageId}, ack), `getOnlineUsers` (ack), `typing` ({roomId, isTyping}), `markAsRead` ({roomId, messageIds}) |
| Server → client | `newMessage`, `messageUpdated`, `userStatus`, `messagesDelivered`, `userTyping`, `messagesRead` |

Messages reach sockets on other replicas through Kafka. Presence (`connectedUsers`, `userStatus`, `getOnlineUsers`) and `typing` / `messagesRead` relays are still per-process, so with 2 or more replicas they only cover users on the same pod.

### 3.6 How `/api` and `/socket.io/` are wired per run mode [code]

The frontend always calls its own origin.

- HTTP: axios `baseURL: "/api"`
- Socket: `io(window.location.origin + "/chat", { transports: ["websocket"] })`, using the default path `/socket.io/`
- `VITE_API_URL` is passed as build args by the Dockerfile and `deploy.sh`, but the frontend code never reads `import.meta.env`.

| Run mode | `/api/*` | `/socket.io/*` (WebSocket) |
|---|---|---|
| **k8s deploy** (`frontend-service` :80 → nginx) | nginx `location /api/` → `http://backend-service:3000`, prefix kept | nginx `location /socket.io/` → `backend-service:3000`, with Upgrade headers |
| **Local dev** (Vite :5173 + `nest start --watch` :3000) | `vite.config.ts` proxies `/api` → `http://localhost:3000` | `vite.config.ts` proxies `/socket.io` → `http://localhost:3000` with `ws: true` [unverified: servers were not started] |
| **Built frontend on another static server** (`local_build/serve_static.py`) | No proxy. Does not work | Does not work |

Backend CORS: HTTP uses `origin: true, credentials: true`; the gateway uses `origin: '*'`.

---

## 4. Environment variables (names only)

Values are never recorded. The table is keyed on the names the code actually reads.

| Name read by code | Where | `.env.example` | k8s source |
|---|---|---|---|
| `PORT` | `main.ts` (default 3000) | missing (only `BACKEND_PORT`) | missing (configmap has only `BACKEND_PORT`) → runs on the default 3000 |
| `DB_HOST`, `DB_PORT` | `app.module.ts`, `data-source.ts` | present | configmap |
| `DB_USERNAME`, `DB_DATABASE` | `app.module.ts` | **missing** (only `DB_USER`, `DB_NAME`) | `backend-deployment.yaml`, from `DB_USER` / `DB_NAME` in the secret |
| `DB_PASSWORD` | `app.module.ts`, `data-source.ts` | present | secret `app-secrets` |
| `DB_USER`, `DB_NAME` | `data-source.ts`, postgres manifest | present | secret `app-secrets` |
| `JWT_SECRET` | `auth.module.ts`, `jwt.strategy.ts` (throws at startup if missing), `ws-jwt-guard.ts`, `chat.gateway.ts` | **missing** (only `JWT_SECRET_KEY`) | secret [unverified] |
| `KAFKA_BROKERS` | `main.ts`, `chat.module.ts` (default `localhost:9092`) | **missing** | configmap |
| `REDIS_HOST`, `REDIS_PORT` | `chat.service.ts` (default `localhost:6379`) | **missing** | configmap |

In Kubernetes, `scripts/k8s-deploy.sh` creates `app-secrets` with `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `JWT_SECRET` (falling back to `JWT_SECRET_KEY`). `k8s/backend-deployment.yaml` maps the DB names to `DB_USERNAME` and `DB_DATABASE`. Manifests name `backend-image:latest` and `frontend-image:latest`; the script replaces them with tags based on the image id.

---

## 5. Running and verifying

### 5.1 Commands (from `package.json`)

```bash
# Install (from the repo root, using the lockfile)
npm ci

# Build
npm run build                            # common-types → backend → frontend
npm run build -w @chatapp/common-types   # tsc; modifies the tracked tsconfig.tsbuildinfo
npm run build -w backend                 # nest build → app/backend/dist/main.js
npm run build -w frontend                # vite build → app/frontend/dist/ (no type checking)

# Tests
npm test                                 # backend jest + frontend vitest
npm test -w backend                      # jest, rootDir=src, *.spec.ts; no DB, Kafka, Redis, or .env
npm test -w frontend                     # vitest run
npm run test:integration -w backend      # Testcontainers Postgres/Redis/Kafka; needs Docker (§5.3)

# Frontend type check
npm run typecheck                        # = tsc --noEmit -p app/frontend

# Lint (check only; `npm run lint` uses --fix and modifies files)
cd app/backend && npx eslint "src/**/*.ts"

# Dev servers (the README's `npm run dev -w ...` scripts do not exist)
npm run start:dev -w backend             # nest start --watch, :3000. Needs Postgres, Kafka, Redis; read the .env caveats in §1.2 first
npm run start -w frontend                # vite, :5173
```

- CI (`.github/workflows/main.yml`): `actions/*@v4`, `npm ci`, then a `build-and-test` job on Node 20 (build, `npm test`, `npm run typecheck`) and an `integration` job (`npm run test:integration -w backend`). Testcontainers requires Node >= 22.22 (its `engines` field), so the integration job needs Node 22; the committed workflow (`f4374f3`) still sets 20 there.
- `npm run test:e2e -w backend` boots the whole `AppModule` without `ignoreEnvFile`, so it pulls in a real Postgres, Kafka, Redis, and a `.env` load. Do not run it; use the integration suite instead.

### 5.2 Latest results (2026-12-25, branch `feat/dashboard-message-features`) [ran]

| Command | Result |
|---|---|
| `npm run build` | Success (exit 0). Tracked `tsconfig.tsbuildinfo` changes were restored |
| `npm test` | Backend jest 17 suites / 200 tests passed; frontend vitest 8 files / 44 tests passed |
| `npm run typecheck` | Success (exit 0) |
| `make demo` | Images built; sign-up, DM, live delivery, and history passed through nginx |
| `npx eslint "src/**/*.ts"` (before the M0 changes) | 1527 problems, 1379 auto-fixable; not run in CI |
| `npm run test:integration -w backend` | 3 suites / 26 tests passed (Docker 29.10, empty `DOCKER_CONFIG`) |

Not verified [unverified]

- Starting the backend server and real HTTP / Socket.IO behavior outside the integration suite
- Deployment to a real cluster (`make deploy`, `make k8s-demo`): `kubectl` and `kind` were not installed; only the script logic was checked with stubs
- Serving uploaded files: uploads are saved under `./uploads/...`, but no Nest static-serving setup was found

### 5.3 Test DB (integration suite) [code]

- `app/backend/test/integration/` (`test/jest-integration.json`). `global-setup.ts` starts throwaway Postgres 15, Redis 7, and Kafka (KRaft) containers with Testcontainers, creates the `chat.message.create` topic, and passes connection details only through `IT_*` variables. `global-teardown.ts` destroys them.
- `chat-app.ts` builds the app with `ConfigModule.forRoot({ ignoreEnvFile: true })` and test-only values. It does not import `data-source.ts`.
- If Testcontainers fails with `docker-credential-desktop.exe ENOENT`, set `DOCKER_CONFIG` to an empty directory; only public images are pulled.
- Suites: `migration.int-spec.ts` (migration up/down on a fresh schema), `message-delivery.int-spec.ts` (idempotency, outbox queries, catch-up), `chat-flow.int-spec.ts` (two app instances over Kafka: join ack, save + ack + cross-instance delivery, deduplicated retries, non-member rejection, outbox recovery, reconnect catch-up).
- New DB-dependent checks belong here, never against an existing DB (§1.1).

---

## 6. Clean code rules

**Naming**

- Use names that reveal the role. Function names describe the action (`saveMessage`, `broadcastToRoom`, `assertRoomMember`).
- Say whose ID it is: `roomId`, `senderId`, `messageId`, `targetUserId`. Avoid ambiguous names such as `id` or `userId1` in new code.
- Convert the JWT payload's `sub` to `userId: number` once, at the boundary. `JwtPayload.sub` is typed `string` but actually carries a numeric id.

**Single responsibility**

- Keep each function and module focused on one responsibility.
- Keep regular functions within **40 lines**; when one exceeds that, split by responsibility rather than mechanically slicing lines. Test blocks (`describe`/`it`/`test`) are exempt, and React JSX components may run up to ~60–80 lines (extract hooks or subcomponents when logic grows).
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
  - HTTP: `main.ts` installs the global pipe from `src/common/validation.ts` (`whitelist: true`, no transform). Properties without a class-validator decorator are dropped, so decorate every DTO field.
  - Socket payloads have type annotations only, with no validation.
- After validation, use narrow types internally.
- Handle failure conditions first (early return / throw) to reduce nesting.
- Do not swallow errors; propagate them so the caller can handle them.
  - HTTP: Nest exceptions
  - Socket: ack responses or `WsException`
- Do not hide errors behind `console.log`. Never log tokens, passwords, or whole user objects (`sendMessage` and others currently log the user payload).

**Side effects and comments**

- Side effects such as DB writes, Kafka publishes, and socket broadcasts must be visible in function names and call order, e.g. `persistMessage` → `broadcastMessage` → `ack`.
- Default to no comments in new code; express intent through clear naming and structure instead. Add a brief comment only when a non-obvious "why" (external constraint, invariant, or concurrency/security gotcha) cannot be expressed in code.

**Change scope**

- Limit changes to the code the task needs. Ship bulk formatting (`eslint --fix`) as a separate PR.
- Preserve existing behavior, and test changed flows on both the success and failure paths.

**Frontend UI and design system**

- All frontend styling must follow `DESIGN.md` (Modern WhatsApp Web reference, CSS Modules `*.module.css` + semantic CSS custom properties in `app/frontend/src/styles/tokens.css`, Light + Dark variables, and the §6 Anti-AI-Slop bans).
- Never introduce Tailwind utility classes, raw hex colors, off-palette hues, external hotlinked UI images, decorative blur blobs, or emoji UI icons in TSX/CSS modules.

---

## 7. Work order and definition of done

### 7.1 Recommended PR order

Status (2026-12-12): items 1–5 are implemented on the current branch history (`79a062b`, `9ec8271`). The list stays as the rationale for that work.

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

Detailed rules, prompts, dispatch matrix, and CLI invocation commands live in `agent-workflow.md`.

**agy** owns implementation, verification, fixes, final decisions, and the final report.
**Codex** and **Claude** review independently in read-only mode. Neither reviewer edits files or commits changes.

1. `agy` reads this guide and `agent-workflow.md`, checks `git status --short` to preserve existing user changes, and confirms scope with the user first when a task is large or ambiguous.
2. `agy` implements the change and runs the relevant verification commands (§5.1). Do not commit or push without explicit user approval.
3. Based on the dispatch rules in `agent-workflow.md` §2, `agy` sends the working-tree diff (plus any newly added files), task criteria, §7.2 DoD, and verification results to **Codex** and/or **Claude** — via Herdr CLI when `HERDR_ENV=1`, or via non-interactive read-only CLI (`codex exec -s read-only --ephemeral -`, `claude -p --no-session-persistence --tools Read,Grep,Glob`) otherwise. Every request includes the §1 restrictions (read-only, no real `.env*` access, no direct DB access).
   - **Codex** checks the diff for logic bugs, regressions, edge cases, and missing tests.
   - **Claude** checks compatibility with related modules, shared policies, conventions, and requirements.
   - If either review fails or times out, record that review as unverified and retain the other result.
4. `agy` verifies each finding against the code and tests, resolves disagreements with a recorded rationale, applies confirmed fixes, and re-runs relevant checks (at most 2 review → fix cycles; hand off remaining items to the user).
5. `agy` presents the final report (`agent-workflow.md` §8) covering change summary, verification results, reviewer findings and decisions, and any unverified or blocked checks.
