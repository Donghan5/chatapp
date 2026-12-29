# Chat App

A modern, real-time chat application built with a microservices architecture, designed for scalability and performance.

## 🚀 Project Overview

This project is a full-stack chat application featuring a decoupled frontend and backend, orchestrated via Kubernetes. It leverages modern web technologies to provide a seamless user experience with real-time messaging capabilities.

## 🛠️ Tech Stack

### Frontend (`app/frontend`)
- **Framework**: React 19
- **Build Tool**: Vite
- **Styling**: CSS Modules (`*.module.css`) + semantic CSS custom properties (`DESIGN.md`)
- **Language**: TypeScript

### Backend (`app/backend`)
- **Runtime**: Node.js
- **Framework**: NestJS
- **Language**: TypeScript
- **Real-time**: WebSocket (ws / Socket.io)
- **Database**: PostgreSQL
- **Message Broker**: Kafka (for scalable message processing)
- **Authentication**: Email/password, JWT

### Infrastructure
- **Containerization**: Docker
- **Orchestration**: Kubernetes (K8s)
- **Management**: Make

## 📂 Project Structure

This is a monorepo workspace managed by npm:

```
.
├── app/
│   ├── frontend/       # React application
│   └── backend/        # Node.js/NestJS API & WebSocket server
├── packages/
│   └── common-types/   # Shared TypeScript definitions
├── demo/               # Docker Compose demo and end-to-end check
├── k8s/                # Kubernetes manifests
├── scripts/            # Deployment scripts used by make
├── Makefile            # Project management commands
└── package.json        # Workspace configuration
```

## 🏁 Getting Started

Run `make` to list every command.

### Try the demo

Needs only Docker with Compose.

```bash
make demo        # build, start, create demo accounts, send a test message
make demo-down   # stop and delete the demo's data
```

Open http://localhost:8080 and log in as `alice@example.com` or `bob@example.com` (password `demo-password`). Use a private window for the second account. Set `DEMO_PORT` if 8080 is taken. The demo reads no `.env` and publishes its port on localhost only.

### Deploy to Kubernetes

Needs `kubectl`, and `kind` for the local variant.

```bash
make k8s-demo        # local kind cluster, generated secrets, demo accounts
make k8s-demo-open   # serve it on http://localhost:8081
make k8s-demo-down   # delete the cluster

make deploy                                          # current context, asks first
make deploy KUBE_CONTEXT=prod REGISTRY=ghcr.io/you   # remote cluster, pushes images
make undeploy                                        # keeps the database volume and secret
```

`make deploy` takes `DB_USER`, `DB_PASSWORD`, `DB_NAME` and `JWT_SECRET` from `.env` (or `ENV_FILE=...`) and stores only those in the cluster. Postgres keeps the password it was first started with, so changing `DB_PASSWORD` later does not change the database.

### Develop

```bash
make install            # npm ci
make check              # unit tests and type check
make test-integration   # real Postgres, Redis and Kafka in throwaway containers
npm run start:dev -w backend   # :3000, needs Postgres, Redis and Kafka
npm run start -w frontend      # :5173
```

## 📊 Current State Resume

- **Architecture**: Monorepo structure established with `npm workspaces`.
- **Frontend**: React app initialized with Vite and CSS Modules.
- **Backend**: NestJS server with HTTP, Socket.IO and Kafka.
- **Infrastructure**: Dockerfiles created for both services. Makefile and K8s manifests ready for local deployment.
- **Dependencies**: Key libraries installed (pg, kafkajs, NestJS).

## Future Plans

- Finish Friends add features in backend/frontend
- AI integration

## DataBase diagram

![Database Diagram](./chatapp_database_schema_v2.png)
[Changed feature] --> added created_at, status, requester and recipient to friend entity