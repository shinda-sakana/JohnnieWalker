# Distill Session Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist and beautifully replay every progressive distillation Agent conversation, document access, returned evidence, and final cards/Skills in the admin console.

**Architecture:** Add an append-only structured Agent-message log beside the stable document-access audit log. Normalize public AI SDK step data through a small adapter, persist it in session orchestration, and expose one enriched detail API consumed by a timeline-focused React client.

**Tech Stack:** TypeScript, SQLite/better-sqlite3, AI SDK `ToolLoopAgent`, Next.js App Router, React, Vitest, CSS.

## Global Constraints

- Never persist API keys, headers, provider raw responses, or hidden reasoning.
- Cap each stored message payload at 256 KiB with explicit truncation metadata.
- Preserve existing sessions and `document_read_events` compatibility.
- Use tests-first for every new production interface.

---

### Task 1: Structured Agent Message Persistence

**Files:**

- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`

**Interfaces:**

- Produces: `AgentMessage`, `addDocumentAgentMessage(sessionId, message)`, and `listDocumentAgentMessages(sessionId)`.

- [ ] Write DB tests asserting ordered structured messages, tool correlation fields, and 256 KiB truncation metadata.
- [ ] Run `pnpm --filter @browser-distill/db test` and verify the tests fail because the methods do not exist.
- [ ] Add the `document_agent_messages` table, indexes, safe serializer, insert and list methods.
- [ ] Run DB tests and typecheck; commit `feat: persist distill agent conversations`.

### Task 2: AI SDK Step Normalization and Session Capture

**Files:**

- Modify: `apps/web/src/server/document-agent.ts`
- Modify: `apps/web/src/server/document-agent.test.ts`
- Modify: `apps/web/src/server/document-sessions.ts`
- Modify: `apps/web/src/server/document-sessions.test.ts`

**Interfaces:**

- Consumes: `addDocumentAgentMessage` from Task 1.
- Produces: `DocumentAgentMessage`, `normalizeAgentStep(step)`, and `runDocumentAgent(..., { onMessage })`.

- [ ] Write Agent tests that expect prompt, model-text, tool-call and tool-result messages without reasoning/provider metadata.
- [ ] Run the focused Agent test and verify failure for the missing callback/normalizer.
- [ ] Implement the public-step normalizer and register AI SDK `onStepEnd` using locally verified fields `stepNumber`, `text`, `toolCalls`, `toolResults`, `finishReason`, and `usage`.
- [ ] Write session tests asserting messages, completion, final context and failure records are persisted.
- [ ] Run the focused session test and verify failure.
- [ ] Wire `onMessage` into orchestration and persist completion/error messages without allowing logging errors to fail distillation.
- [ ] Run Web tests and typecheck; commit `feat: record distill agent timeline`.

### Task 3: Enriched Session APIs

**Files:**

- Modify: `packages/db/src/index.ts`
- Modify: `apps/web/src/app/api/distill-sessions/route.ts`
- Modify: `apps/web/src/app/api/distill-sessions/[id]/route.ts`
- Modify: `apps/web/src/server/document-sessions.test.ts`

**Interfaces:**

- Produces: session summaries with snapshot `{ title, url, domain }`, and detail `{ session, snapshot, messages, events, finalContext, result }`.

- [ ] Add failing tests for snapshot metadata, status/domain filters and enriched detail shape.
- [ ] Implement DB summary joins and service/API detail projection while keeping historical sessions valid.
- [ ] Run Web and DB tests/typechecks; commit `feat: expose distill session details`.

### Task 4: Timeline View Model and Admin UI

**Files:**

- Create: `apps/web/src/app/read-sessions/timeline.ts`
- Create: `apps/web/src/app/read-sessions/timeline.test.ts`
- Modify: `apps/web/src/app/read-sessions/page.tsx`
- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/layout.tsx`

**Interfaces:**

- Consumes: enriched detail API from Task 3.
- Produces: `buildTimeline(messages, events)` with historical fallback and filterable visual entries.

- [ ] Write failing view-model tests for chronological merging, visual category mapping, document-event fallback and filters.
- [ ] Implement the minimal pure timeline adapter and pass tests.
- [ ] Replace the existing diagnostics layout with searchable/filterable session list, metrics header, colored timeline, expandable payloads and result tabs for evidence/cards/Skills.
- [ ] Add responsive timeline, result-card, Skill-operation and status styling.
- [ ] Run Web tests, typecheck and build; commit `feat: add distill session management console`.

### Task 5: Documentation and Full Verification

**Files:**

- Modify: `README.md`

- [ ] Document session history, privacy boundary, filters, timeline and rerun behavior.
- [ ] Run `pnpm format`, `pnpm format:check`, `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm smoke:progressive`.
- [ ] Restart only the verified local browser-distill Next process and probe `/api/health`, `/api/distill-sessions`, and `/read-sessions` for HTTP 200.
- [ ] Commit `docs: document distill session management` and confirm a clean worktree.
