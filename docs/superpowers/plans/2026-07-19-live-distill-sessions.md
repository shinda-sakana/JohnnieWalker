# Live Distill Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the distillation session console update status, Agent records, document accesses, and results in real time through SSE.

**Architecture:** SQLite remains the source of truth. A small in-process notifier wakes per-session SSE streams, while periodic cursor checks recover missed notifications. The client consumes full detail snapshots and falls back to low-frequency fetching when the stream is unavailable.

**Tech Stack:** Next.js App Router, React, TypeScript, Web `ReadableStream`/`EventSource`, Vitest, SQLite.

## Global Constraints

- Persist before publishing every update.
- Do not add a database migration or external queue.
- Close listeners, timers, and connections on abort or terminal state.
- Preserve existing filtering, rerun, result tabs, and historical-session behavior.

---

### Task 1: Session notifier and version cursor

**Files:**

- Create: `apps/web/src/server/session-events.ts`
- Create: `apps/web/src/server/session-events.test.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`

**Interfaces:**

- Produces: `createSessionEventHub(): { publish(sessionId): void; subscribe(sessionId, listener): () => void }`.
- Produces: `getDocumentReadSessionCursor(sessionId): string | undefined` from the database.

- [ ] Write failing tests proving isolated publish/subscribe, unsubscribe, listener-error isolation, and cursor changes for session/event/message writes.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/session-events.test.ts` and `pnpm --filter @browser-distill/db test` and confirm expected failures.
- [ ] Implement the minimal event hub and database cursor query.
- [ ] Re-run both tests and confirm they pass.
- [ ] Commit with `feat: add distill session event signaling`.

### Task 2: Publish persisted orchestration changes

**Files:**

- Modify: `apps/web/src/server/document-sessions.ts`
- Modify: `apps/web/src/server/document-sessions.test.ts`
- Modify: `apps/web/src/server/runtime.ts`

**Interfaces:**

- Consumes: event hub `publish(sessionId)`.
- Produces: document session service that notifies after each persisted state, event, or message change.

- [ ] Add failing orchestration tests that record notifications through success and failure paths and prove publisher errors do not fail a session.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/document-sessions.test.ts` and confirm failure.
- [ ] Inject the publisher, publish only after successful database writes, and construct one shared hub in runtime.
- [ ] Re-run the focused tests and confirm they pass.
- [ ] Commit with `feat: publish live distill session changes`.

### Task 3: SSE snapshot stream

**Files:**

- Create: `apps/web/src/server/session-stream.ts`
- Create: `apps/web/src/server/session-stream.test.ts`
- Create: `apps/web/src/app/api/distill-sessions/[id]/events/route.ts`
- Modify: `apps/web/src/server/runtime.ts`

**Interfaces:**

- Produces: `createSessionSnapshotStream({ sessionId, signal, getDetail, getCursor, subscribe, heartbeatMs, pollMs })`.
- Produces: SSE events `snapshot`, `complete`, and heartbeat comments.

- [ ] Write failing tests for immediate snapshot, notification update, polling recovery, terminal close, abort cleanup, and missing session.
- [ ] Run the focused stream test and confirm failure.
- [ ] Implement SSE encoding and the stream lifecycle, then expose it through the dynamic API route with no-cache/no-buffer headers.
- [ ] Re-run focused tests and Web typecheck.
- [ ] Commit with `feat: stream distill session snapshots over sse`.

### Task 4: Client live-session state

**Files:**

- Create: `apps/web/src/app/read-sessions/live-session.ts`
- Create: `apps/web/src/app/read-sessions/live-session.test.ts`
- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`

**Interfaces:**

- Produces pure `mergeSessionSnapshot` and connection-state helpers.
- Consumes browser `EventSource` in a React effect tied to selected session ID.

- [ ] Write failing pure-state tests for detail/list synchronization, terminal state, and new timeline record detection.
- [ ] Run the focused test and confirm failure.
- [ ] Implement helpers and integrate EventSource, cleanup, reconnection state, initial fetch, completion close, and 5-second fallback refresh.
- [ ] Re-run focused tests and Web typecheck.
- [ ] Commit with `feat: update distill sessions live in the console`.

### Task 5: Live console presentation

**Files:**

- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/read-sessions/live-session.test.ts`

**Interfaces:**

- Consumes: connection state and new-record count from Task 4.
- Produces: connection badge, active phase, animated records, and non-intrusive new-record affordance.

- [ ] Extend failing state tests for the bottom-follow decision.
- [ ] Implement the connection badge, running pulse, timeline live region, entry animation, bottom-only auto-follow, and “new records” button.
- [ ] Run focused tests, typecheck, and inspect the page against running and completed sessions.
- [ ] Commit with `feat: polish the live distill session console`.

### Task 6: Full verification

**Files:**

- Modify only files required by verification findings.

- [ ] Run `pnpm format` and `pnpm format:check`.
- [ ] Run `pnpm test` and confirm every workspace test passes.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm build` and confirm both extension and Web production builds succeed.
- [ ] Probe `/api/health`, inspect `git diff --check`, and confirm the worktree contains only intended changes.
- [ ] Commit any verification-only corrections, then report the resulting commits and restart requirement.
