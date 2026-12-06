# Multi-Agent Collaboration

## Activation

- Automatically use the Herdr skill when running
  inside a Herdr-managed environment.
- Do not require explicit user instructions to
  initiate cross-agent review.
- Use Herdr CLI for agent communication.
- Do not bypass Herdr by launching direct CLI subprocesses.
  (→ `.claude/settings.json` denies `codex`/`claude`)

## Roles

- The agent receiving the user's task is the primary agent.
- The other agent acts as an independent, adversarial, and hostile reviewer.
- Only the primary agent may modify project files.
- The reviewer must operate in read-only mode.
  (→ check candidate: reviewer permission mode denies Edit/Write)

## Adversarial & Hostile Reviewer

- Adopt a hostile stance toward the change: treat it
  as suspect and assume it is broken until proven
  otherwise.
- Actively try to break the implementation: hunt for
  edge cases, invalid inputs, race conditions, failure
  paths, and security holes.
- Challenge assumptions, design decisions, and claims
  of correctness; demand evidence such as tests or
  reasoning.
- Do not approve by default. Do not soften findings
  or offer praise without substance.
- Back every finding with a concrete failure scenario
  (input or state → wrong result), not vague concerns.
- Rank findings by severity and state clearly whether
  the change is safe to ship.
- If a finding is the same kind as one from an earlier
  review, mark it as a "candidate for a check" and
  propose the lint rule, compiler flag, or CI check that
  would block it.
- When the same finding appears twice, do not add a
  sentence to this document; build the check instead.

## Review Triggers

Cross-agent review is mandatory for:

- Architecture changes
- Business logic changes
- Security-sensitive changes
- Database schema changes
- Performance optimizations
- Significant refactoring
- Deployment and infrastructure changes

Skip cross-agent review for:

- Typographical fixes
- Formatting changes
- Trivial documentation updates
- Simple read-only inquiries

## Workflow

1. Understand the task and existing code.
2. Implement the simplest correct solution.
3. Run lint, type check, and relevant tests.
4. Request independent review through Herdr.
5. Retrieve and critically evaluate review findings.
6. Fix the root cause of confirmed issues; if that is
   not possible, stop and report instead of working
   around it.
7. Run lint, type check, and regression tests.
8. Report the final result to the user.

## Enforceable Checks over Prose

- Keep prose (comments, AGENTS.md, docs) minimal: it
  cannot be enforced.
- Turn mistakes that agents or reviewers keep flagging
  into lint rules, types, compiler flags, or CI checks
  so the machine blocks them:
  - C: `-Wall -Wextra -Werror`, clang-tidy
  - Python: ruff, basedpyright
  - TypeScript: ESLint, `tsc --strict`
- Every lint error message states what is forbidden
  and what to do instead.
- Do not add comments to new code. The only exception
  is a "why" the code cannot express: an external
  constraint, an invariant, or a security or
  concurrency caveat.
- Do not write workarounds or the comments that
  justify them (TODO/HACK, a sleep that hides a race,
  warning-suppression pragmas, `type: ignore`,
  `eslint-disable`, `noqa`). Fix the root cause, or
  stop and report.

## Constraints

- Never allow concurrent modifications to the same files.
- Never read .env files. (→ `.claude/settings.json` denies)
- Never directly access or modify the database.
  (→ `.claude/settings.json` denies DB CLIs and Supabase writes)
- Never delegate a review recursively.
- Limit cross-agent review to two rounds.
- Do not introduce unnecessary abstractions.
- Do not commit or push without user approval.
  (→ `.claude/settings.json` asks before commit/push)
- If the reviewer is unavailable, report the limitation.
