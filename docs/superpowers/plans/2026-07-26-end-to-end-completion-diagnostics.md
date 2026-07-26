# End-to-End Completion Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce one privacy-safe local timeline covering structure capture, knowledge preparation, and streamed generation for every prediction.

**Architecture:** Carry the extension trace ID through the validated stream request as `diagnosticRequestId`. Inject a best-effort diagnostic sink into live-tree and server completion services; both write normalized metadata records to the existing rotating text log, while the extension retains tab/frame enrichment through its existing diagnostics endpoint.

**Tech Stack:** TypeScript, Zod, Vitest, Chrome MV3 messaging, Next.js route handlers, NDJSON streaming.

## Global Constraints

- Never log page/caret text, retrieval term values, prompts, generated candidate text, or knowledge file contents.
- Logging failures must not alter, delay, or fail completion.
- Every request-stage record carries `diagnosticRequestId`; server stages also carry `sessionId` and `requestFamilyId`.
- Preserve the existing 10 MiB rotation policy and unrelated working-tree changes.

---

### Task 1: Correlation contract

**Files:** Modify/test `packages/shared/src/completion-stream.ts` and `packages/shared/src/completion-stream.test.ts`; modify/test `apps/extension/src/completion/controller.ts` and `controller.test.ts`.

**Interfaces:** `CompletionStreamRequest.diagnosticRequestId: string`; controller assigns its current trace ID.

- [ ] Add failing schema and controller tests asserting the same diagnostic ID crosses the transport boundary.
- [ ] Run focused shared and extension tests and confirm missing-field failures.
- [ ] Add the required schema field and controller assignment.
- [ ] Re-run focused tests and commit `feat: correlate completion diagnostics end to end`.

### Task 2: Structure lifecycle coverage

**Files:** Modify/test `apps/extension/src/live-tree/client.ts`, `client.test.ts`, `apps/extension/src/contents/editor-suggestions.ts`, and `apps/extension/src/completion/debug.ts`.

**Interfaces:** live-tree diagnostic callback emits `tree-initialize-start/complete/failure`, `tree-flush`, `tree-refresh-start/complete`, and caret/disclosure metrics without text.

- [ ] Add failing tests for initialize and flush lifecycle records plus persistence of the new `structure` category.
- [ ] Run focused tests and confirm lifecycle entries are absent.
- [ ] Implement best-effort metadata callbacks and allow the real-page sink to persist `structure`.
- [ ] Re-run focused tests and commit `feat: trace live document structure lifecycle`.

### Task 3: Knowledge and generation server coverage

**Files:** Create `apps/web/src/server/completion-diagnostics.ts` and test; modify/test `completion-context-service.ts`, `completion-context-service.test.ts`, `completion-stream-service.ts`, and `completion-stream-service.test.ts`; modify `runtime.ts`.

**Interfaces:** `CompletionDiagnosticSink(event)` accepts category/name/correlation/data; context `prepare(..., diagnostics)` and stream service emit ordered metadata records through a sink backed by `appendCompletionDiagnostics`.

- [ ] Add failing tests asserting empty/matched/cache-hit knowledge timelines and generation first-append/terminal/failure timelines under one ID.
- [ ] Run focused web tests and confirm missing records.
- [ ] Implement a nonthrowing server sink and inject it through runtime, context preparation, and stream generation.
- [ ] Re-run focused tests and commit `feat: trace knowledge and generation lifecycle`.

### Task 4: End-to-end verification

**Files:** Modify only files required by a newly reproduced failure.

- [ ] Run extension, shared, web, and document-reader test suites.
- [ ] Run affected package type checks and extension build.
- [ ] Verify `git diff --check` and that unrelated dirty files remain uncommitted.
- [ ] Inspect a fixture timeline to confirm ordered structure, knowledge, and generation records share one diagnostic ID and contain no protected text.
