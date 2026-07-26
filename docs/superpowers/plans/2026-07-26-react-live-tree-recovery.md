# React Live Tree Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover completion after React replaces the captured editor subtree, and continue completion when knowledge retrieval terms are empty.

**Architecture:** Add an explicit replace-in-place live-tree protocol operation and let the content client invoke it once after a caret miss, following one animation-frame boundary. Keep one registry entry/tree per tab and retry disclosure only after the replacement succeeds. Normalize empty completion terms to an empty knowledge result in the context service boundary.

**Tech Stack:** TypeScript, Chrome Extension APIs, Vitest, pnpm, React-hosted DOM pages.

## Global Constraints

- One tab owns exactly one live tree; refresh replaces its contents rather than adding another tree.
- Completion generation starts only after document disclosure and knowledge preparation complete.
- A caret lookup attempt refreshes at most once.
- Existing user changes outside the listed files remain untouched.

---

### Task 1: Replace a stale tab tree in place

**Files:**
- Modify: `apps/extension/src/live-tree/messages.ts`
- Modify: `apps/extension/src/live-tree/tab-tree-host.ts`
- Test: `apps/extension/src/live-tree/messages.test.ts`
- Test: `apps/extension/src/live-tree/tab-tree-host.test.ts`

**Interfaces:**
- Produces: message `{ type: "live-tree-replace"; navigationKey: string; capture: CaptureDocument }`.
- Produces: `registry.replace({ tabId, frameId, navigationKey, capture }): LiveTreeState` preserving the existing tree identity while increasing its version.

- [ ] Add failing registry and message-handler tests proving replacement keeps one tab entry and accepts subsequent disclosure calls.
- [ ] Run `pnpm --filter @browser-distill/extension test -- src/live-tree/tab-tree-host.test.ts src/live-tree/messages.test.ts` and verify the missing operation fails.
- [ ] Implement the message and registry operation using the existing live-tree document replacement primitive.
- [ ] Re-run the focused tests and verify they pass.
- [ ] Commit only Task 1 files with `fix(extension): replace stale live tree in place`.

### Task 2: Recapture once after React invalidates caret paths

**Files:**
- Modify: `apps/extension/src/live-tree/client.ts`
- Modify: `apps/extension/src/contents/editor-suggestions.ts`
- Test: `apps/extension/src/live-tree/client.test.ts`

**Interfaces:**
- Consumes: `live-tree-replace` from Task 1.
- Produces: `createLiveTreeClient({ waitForRender? }): locateCaret()` behavior that flushes, expands, waits one frame, recaptures/replaces, and retries once.

- [ ] Add a failing client test whose first tree has a stale path and whose replacement tree contains the caret node; assert one replacement and a valid locator.
- [ ] Add a failing persistent-miss test asserting exactly one replacement and `undefined`.
- [ ] Run `pnpm --filter @browser-distill/extension test -- src/live-tree/client.test.ts` and verify both tests fail for the absent recovery behavior.
- [ ] Implement a private lookup helper, inject a render-frame waiter for deterministic tests, replace the same navigation tree once, recreate the observer against refreshed state, and retry lookup.
- [ ] Wire the browser implementation to `requestAnimationFrame` and add refresh diagnostics without logging document text.
- [ ] Re-run the focused tests and commit with `fix(extension): recover caret after React remount`.

### Task 3: Treat empty completion terms as no knowledge matches

**Files:**
- Modify: `apps/web/src/server/completion-context-service.ts`
- Test: `apps/web/src/server/completion-context-service.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Test: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `completionTerms()` may return `[]`; context preparation returns `knowledgeSkills: []` and still resolves.

- [ ] Add failing tests for an empty model term payload and for context preparation continuing without retrieval.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/model.test.ts src/server/completion-context-service.test.ts` and verify the current empty-term exception fails them.
- [ ] Remove the nonempty model assertion and skip knowledge search when the normalized list is empty.
- [ ] Re-run focused tests and commit with `fix(web): continue completion without retrieval terms`.

### Task 4: Regression verification

**Files:**
- Modify only files required by failures caused by Tasks 1–3.

- [ ] Run `pnpm --filter @browser-distill/extension test`.
- [ ] Run `pnpm --filter @browser-distill/web test`.
- [ ] Run `pnpm --filter @browser-distill/extension typecheck` and `pnpm --filter @browser-distill/web typecheck`.
- [ ] Run `pnpm --filter @browser-distill/extension build`.
- [ ] Inspect `git diff --check` and `git status --short`, preserving unrelated dirty files.
- [ ] If verification requires a repair, add a failing regression test first, make the minimum repair, and commit it separately.
