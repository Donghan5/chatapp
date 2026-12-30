# Chat App

Real-time chat application built with React, NestJS, PostgreSQL, Kafka, and Redis.

## Demo

### Dashboard (Light and Dark Mode)

| Light Mode | Dark Mode |
|---|---|
| ![Chat Dashboard Light](./docs/images/demo-dashboard-light.png) | ![Chat Dashboard Dark](./docs/images/demo-dashboard-dark.png) |

### Landing Page

![Landing Page](./docs/images/demo-landing.png)

## Architecture

```mermaid
flowchart TB
    Browser["Browser Client (React 19, Vite, CSS Modules)"]

    subgraph Stack["Kubernetes / Docker Stack"]
        Nginx["Frontend / Nginx (3 replicas): SPA + /api/ and /socket.io/ proxy"]

        subgraph Backend["Backend Service (NestJS 11 + Socket.IO, 3 replicas)"]
            PodA["Backend Pod A (REST, WS Gateway, Outbox Relay)"]
            PodB["Backend Pod B / C (REST, WS Gateway, Outbox Relay)"]
        end

        PG[("PostgreSQL 15: users, friends, rooms, messages, reactions")]
        Kafka[["Apache Kafka (KRaft): topic chat.message.create"]]
        Redis[("Redis: best-effort socket sessions")]
    end

    Browser -->|"HTTP /api/* and WS /socket.io/*"| Nginx
    Nginx -->|"HTTP + WS Upgrade"| PodA
    Nginx -->|"HTTP + WS Upgrade"| PodB

    PodA -->|"Persist + idempotency (client_message_id)"| PG
    PodB -->|"Persist + idempotency (client_message_id)"| PG
    PodA -->|"Publish + consume (per-pod group)"| Kafka
    PodB -->|"Publish + consume (per-pod group)"| Kafka
    PodA -.->|"Session SET / DEL"| Redis
    PodB -.->|"Session SET / DEL"| Redis
```

### Message Delivery Flow

```mermaid
sequenceDiagram
    participant C1 as Sender Client
    participant A as Backend Pod A
    participant DB as PostgreSQL
    participant K as Kafka (chat.message.create)
    participant B as Backend Pod B
    participant C2 as Recipient Client

    C1->>A: sendMessage (roomId, content, clientMessageId)
    A->>DB: assertRoomMember and idempotent INSERT
    DB-->>A: Stored message (id)
    A-)K: Publish event (key = roomId)
    A-->>C1: Ack { ok: true, message }
    Note over A,DB: Outbox relay retries rows where published_at IS NULL
    K--)A: Consume (Pod A broadcast group)
    K--)B: Consume (Pod B broadcast group)
    A-->>C1: newMessage (membership verified)
    B-->>C2: newMessage (membership verified)
```

## Stack

| Layer | Technologies |
|---|---|
| Frontend (`app/frontend`) | React 19, React Router 7, Vite 5, CSS Modules ([DESIGN.md](./DESIGN.md)), TypeScript |
| Backend (`app/backend`) | Node.js 20+, NestJS 11 (Express, Socket.IO `/chat`), TypeORM, JWT |
| Data & Messaging | PostgreSQL 15, Apache Kafka (KRaft), Redis |
| Packaging & Deploy | Docker, Docker Compose (`demo/`), Kubernetes (`k8s/`), GNU Make |

## Repository Layout

```
.
├── app/
│   ├── frontend/       # React SPA, Vite config, Nginx proxy
│   └── backend/        # NestJS API, Socket.IO gateway, Kafka consumer, outbox relay
├── packages/
│   └── common-types/   # Shared TypeScript types
├── demo/               # Standalone Docker Compose stack and E2E smoke check
├── docs/images/        # Demo screenshots
├── k8s/                # Kubernetes manifests
├── scripts/            # Deployment helpers invoked by Make
├── DESIGN.md           # UI tokens and CSS Modules guidelines
├── milestone.md        # Production roadmap
├── Makefile            # Demo, deploy, and dev targets
└── package.json        # npm workspaces root
```

## Getting Started

Run `make` to list available targets.

### Local Demo

Requires Docker with Compose.

```bash
make demo        # build, start, create demo accounts, send a test message
make demo-down   # stop and remove demo containers and volumes
```

Open http://localhost:8080 and sign in as `alice@example.com` or `bob@example.com` (password: `demo-password`). Use a private window for the second account. Override the port with `DEMO_PORT`. The demo reads no `.env` file and binds to localhost only.

### Kubernetes

Requires `kubectl`, plus `kind` for the local cluster demo.

```bash
make k8s-demo        # local kind cluster, generated secrets, demo accounts
make k8s-demo-open   # port-forward frontend-service to http://localhost:8081
make k8s-demo-down   # delete the kind cluster

make deploy                                          # current context, asks first
make deploy KUBE_CONTEXT=prod REGISTRY=ghcr.io/you   # remote cluster, pushes images
make undeploy                                        # keeps the database volume and secret
```

`make deploy` reads `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `JWT_SECRET` from `.env` (or `ENV_FILE=...`) and writes them to the cluster secret. Postgres keeps the password it was initialized with, so changing `DB_PASSWORD` later does not update the existing database.

### Development

```bash
make install                   # npm ci
make check                     # unit tests and frontend typecheck
make test-integration          # Testcontainers Postgres, Redis, and Kafka suite
npm run start:dev -w backend   # :3000 (requires Postgres, Redis, Kafka)
npm run start -w frontend      # :5173
```

## Roadmap

Open items and milestones are tracked in [milestone.md](./milestone.md).
