# Agent Workflow

This document defines the implementation and cross-review harness for `chatapp` (TypeScript / NestJS / React monorepo) across **agy**, **Codex**, and **Claude**.
All agents follow this document alongside the mandatory repository rules in `AGENTS.md` (especially §1 access restrictions, §5 verification commands, §6 clean code rules, and §7.2 definition of done).

---

## 0. Execution Environment

- **Herdr-managed environment (`HERDR_ENV=1`)**:
  - Use the Herdr CLI/skill to communicate with the Codex and Claude panes.
  - Do not spawn `codex` or `claude` directly as subprocesses when Herdr manages them.
- **Standard environment (no Herdr)**:
  - `agy` invokes `codex` and `claude` directly via non-interactive, read-only CLI commands (§7).
- Reviews start automatically according to §2 without waiting for a separate user prompt.
- Every reviewer request must carry the `AGENTS.md` §1 restrictions (read-only, no real `.env*` access, no direct DB access).

---

## 1. Roles

| Agent | Role | Scope |
|---|---|---|
| **agy** | Implementer + final decision maker | Full task, implementation, verification, fixes, final report |
| **Codex** | Diff precision reviewer (read-only) | Working-tree diff and newly added files |
| **Claude** | Repo consistency reviewer (read-only) | Whole repository / related modules alongside the change |

- **Only `agy` modifies project files.** Reviewers operate strictly in read-only mode and never edit files, run destructive commands, or commit changes.
- **`agy` always makes the final call.** Reviewer findings are recommendations, not commands.
- When Codex and Claude disagree, `agy` verifies both claims against the code and tests, decides, and records a one-line rationale in the final report.

---

## 2. Reviewer Dispatch Rules

| Situation | Reviewer(s) |
|---|---|
| Small fix, bug fix, local refactor | Codex |
| Frontend UI / styling change | Claude (add Codex if logic/state also changed) |
| Business logic change, performance optimization | Codex |
| Test additions or test fixes | Codex |
| Long logs, traces, or spec/requirement analysis | Claude |
| New module, structural or interface/DTO/event change | Claude (add Codex if logic is non-trivial) |
| Large refactor | Codex + Claude in parallel |
| Auth, permissions, concurrency, Socket.IO/Kafka/Redis flows | Codex + Claude in parallel |
| DB schema / TypeORM migration, Docker/k8s/CI/infra change | Codex + Claude in parallel |
| Pre-merge / pre-PR / evaluation check | Codex + Claude in parallel |

Skip review for:
- Typos, comments, formatting-only edits
- Trivial documentation updates
- Read-only exploration or Q&A with no code changes

---

## 3. Pipeline

```
0. [Large change or ambiguous scope] agy: confirm plan and scope with the user first
1. agy: read AGENTS.md, inspect `git status --short`, implement the simplest correct solution
2. agy: run relevant checks (build, unit tests, typecheck, scoped lint, integration tests if applicable)
3. agy: collect the working-tree diff (`git diff` + new untracked files for this task) and dispatch reviewer(s) per §2
4. Codex / Claude: review in read-only mode (in parallel when both are dispatched) and return §4 output
5. agy: verify findings against code/tests → add reproduction tests if needed → fix root causes → re-run checks
6. Repeat steps 3–5 if needed (max 2 cycles) → produce final report (§8)
```

- **Pre-implementation check**: For large changes, architectural shifts, or ambiguous requirements, align with the user before writing code. For clear, scoped tasks, proceed directly to step 1.
- **Verification commands** (`AGENTS.md` §5.1):
  - `npm run build` (restore unintended tracked `packages/common-types/tsconfig.tsbuildinfo` changes per `AGENTS.md` §1.3)
  - `npm test` (or workspace-scoped `npm test -w backend` / `npm test -w frontend`)
  - `npm run typecheck`
  - `cd app/backend && npx eslint <changed files>` (check without `--fix`)
  - `npm run test:integration -w backend` when DB/Kafka/Redis/migration flows change and Docker is available; otherwise record as unverified.
- **Cycle limit**: At most **2 review → fix cycles**. Any unresolved items after 2 cycles are handed off to the user in the final report.
- **Root-cause rule**: If a root cause cannot be fixed safely, stop and report instead of adding workarounds.
- **Unavailable reviewer**: If a reviewer fails, times out, or is unavailable, retain the other reviewer's result and record the missing review as unverified in the final report.
- **No unapproved commits**: Never run `git commit` or `git push` without explicit user approval. Reviews always run against the working-tree diff.

---

## 4. Review Output Format (Codex & Claude)

Sort all findings by severity (`high` → `med` → `nit`) using this exact structure:

```markdown
- [severity] path/to/file:line — concise summary of the issue
  Evidence: reproduction condition (input or state → wrong result) and impact
  Suggestion: fix direction (include code or a failing repro test only when helpful)
```

Severity levels:
- `high` — crash, data loss, auth/permission bypass, security issue, broken contract, requirement violation, race condition
- `med` — missing edge case, weak error handling, missing test for a changed path, real maintainability or consistency issue
- `nit` — minor polish

Additional rules:
- End with `safe to ship: yes` or `safe to ship: no`.
- If the same class of issue has appeared in a prior review, tag it `[check candidate]` and propose a lint rule, TypeScript compiler flag, or CI check to prevent it mechanically.
- **If there are no issues, output only `No issues found.` followed by `safe to ship: yes`. Do not invent findings.**

---

## 5. agy's Resolution Rules

| Severity | Action |
|---|---|
| `high` | Must fix. If rejected, record a concrete technical rebuttal backed by code/tests. |
| `med` | `agy` decides to fix or defer (if deferred, record a one-line reason). |
| `nit` | Do not auto-fix; list under `Nits` in the final report. |

- **Cross-reviewer agreement**: If both Codex and Claude flag the same issue, escalate its severity by one level (`nit` → `med`, `med` → `high`).
- **Check promotion**: When a `[check candidate]` recurs twice, add or propose a mechanical check (ESLint rule, `tsconfig` option, or CI step) instead of adding more prose to docs.

---

## 6. Reviewer Prompts

Include the task criteria, `AGENTS.md` §7.2 DoD, verification results, and the working-tree diff (plus newly created file contents) in each request.

### Codex (Diff Precision Reviewer)

```text
You are the diff precision reviewer for the `chatapp` repository (TypeScript / NestJS / React).
Review ONLY the provided diff and newly added files. Operate strictly in read-only mode.
Assume the change has bugs and try to break it. Do not approve without evidence.

Mandatory constraints (AGENTS.md §1):
- Read-only: do NOT edit, create, or delete files, and do NOT run destructive commands or git commits.
- Do NOT open, search, print, or source real `.env*` files (only `.env.example` is allowed).
- Do NOT connect to any database or run TypeORM CLI commands.

Look for:
- Logic bugs, off-by-one errors, inverted conditions, broken pagination/cursor math
- Missing error handling, swallowed exceptions, unhandled promise rejections
- Race conditions, Socket.IO/Kafka/Redis ordering or retry/idempotency bugs
- Missing runtime validation (e.g., undecorated Nest DTO fields dropped by ValidationPipe whitelist, unvalidated Socket.IO payloads)
- Boundary values, empty/null/undefined inputs, missing unit or integration tests for changed success/failure paths

Do NOT:
- Nitpick formatting, style, or naming
- Propose broad redesigns outside the diff
- Raise speculative findings without concrete evidence
- Modify any files (present repro tests as code snippets only)

When reporting a bug, include a minimal failing reproduction test snippet if feasible.
Follow agent-workflow.md §4 output format.
If there are no issues, output only:
No issues found.
safe to ship: yes
```

### Claude (Repo Consistency Reviewer)

```text
You are the repository consistency reviewer for the `chatapp` repository (TypeScript / NestJS / React).
Inspect the change together with the rest of the repository and related modules. Operate strictly in read-only mode.

Mandatory constraints (AGENTS.md §1):
- Read-only: do NOT edit, create, or delete files, and do NOT run destructive commands or git commits.
- Do NOT open, search, print, or source real `.env*` files (only `.env.example` is allowed).
- Do NOT connect to any database or run TypeORM CLI commands.

Look for:
- Drift from existing architecture, conventions, AGENTS.md §6 clean code rules (including the 40-line function length guideline and minimal-comments rule), and `DESIGN.md` (for frontend UI changes: semantic tokens, Light/Dark variables, and anti-AI-slop bans)
- Bypassing or duplicating shared policies (e.g., `ChatRoomService.assertRoomMember`, `JwtAuthGuard` / `WsJwtGuard`, `MessageService.persistMessage`, frontend `components/` vs `features/*/hooks` vs `features/*/api` boundaries)
- Broken callers, contract mismatches across `@chatapp/common-types`, backend API/Socket.IO events, and frontend consumers
- Dead code or unnecessary abstractions introduced by the change
- Missing requirements, DoD gaps (AGENTS.md §7.2), or unintended tracked-file changes (e.g., `tsconfig.tsbuildinfo`)

Do NOT:
- Do line-by-line bug hunting that belongs to Codex
- Nitpick style or formatting
- Propose large redesigns outside the task scope
- Modify any files

Follow agent-workflow.md §4 output format.
If there are no issues, output only:
No issues found.
safe to ship: yes
```

---

## 7. Reviewer Invocation & Permissions

Reviewers are always invoked in **read-only** mode with each CLI's **default model** (override only if the user explicitly requests a specific model).

### Herdr Mode (`HERDR_ENV=1`)

- Send the §6 prompt, diff summary/path, and verification output to the existing Codex and/or Claude panes via the Herdr CLI.
- Ensure reviewer panes remain read-only and do not edit files.

### Direct CLI Mode (Standard Environment)

- **Codex** (reads prompt + diff from stdin, read-only sandbox, no persisted session):
  ```bash
  codex exec -s read-only --ephemeral - <<'EOF'
  <§6 Codex prompt + task criteria + verification results + working-tree diff>
  EOF
  ```
- **Claude** (non-interactive print mode, strictly read-only built-in tools, no persisted session):
  ```bash
  claude -p --no-session-persistence --tools Read,Grep,Glob <<'EOF'
  <§6 Claude prompt + task criteria + verification results + working-tree diff>
  EOF
  ```
- Never use `--dangerously-bypass-approvals-and-sandbox` or `--allow-dangerously-skip-permissions`.

---

## 8. Final Report (agy)

Present this summary when the task is complete:

```markdown
## Change Summary
- What changed and why (2–4 bullets)

## Verification
- Commands run and results (`npm run build`, `npm test`, `npm run typecheck`, eslint, integration tests)

## Review Results
- Reviewers run: Codex / Claude (or note if skipped / unverified)
- Applied: [high/med findings fixed]
- Deferred / Rejected: [finding — one-line rationale]
- Nits: [list]
- Unresolved (>2 cycles): [list, if any]

## Unverified / Blocked
- Checks not run and why (e.g., Docker unavailable, env var names only — never values)
```

---

## 9. Code Quality: Checks Over Prose

- Keep prose rules minimal; prefer mechanical enforcement.
- Turn recurring review findings into automated checks:
  - TypeScript strictness and `npm run typecheck`
  - ESLint rules with actionable messages (what is disallowed and what to use instead)
  - Unit tests (`npm test`) and Testcontainers integration tests (`npm run test:integration -w backend`)
  - GitHub Actions CI checks (`.github/workflows/main.yml`)
- Default to no comments in new code; rely on clear naming and structure instead. Add a brief comment only when a non-obvious "why" (external constraint, invariant, or concurrency/security gotcha) cannot be expressed in code.
- Do not add workaround code or suppression comments (`TODO`/`HACK`, `sleep` to hide races, `eslint-disable`, `@ts-ignore`, `@ts-expect-error` without justification). Fix the root cause or stop and report.

---

## 10. Hard Constraints

- **Single writer**: Only `agy` edits files; multiple agents never edit the same file concurrently.
- **No real `.env*` access**: Never open, search, print, or source real `.env*` files (`AGENTS.md` §1.2).
- **No direct DB access**: Never connect to any DB or run TypeORM CLI (`AGENTS.md` §1.1).
- **No review re-delegation**: Reviewers do not delegate reviews to other agents.
- **No speculative abstractions**: Abstract only when real duplication or a shared policy exists.
- **Preserve user changes**: Run `git status --short` before starting; never revert unrelated edits or commit unintended tracked-file changes (such as `packages/common-types/tsconfig.tsbuildinfo`).
- **Explicit approval for git write ops**: Never commit, push, or open a PR without the user's explicit approval.
