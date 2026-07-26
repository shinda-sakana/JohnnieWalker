# Completion Request Tracing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add privacy-safe request-level causal tracing that explains why the completion popup appears, updates, closes, or produces no selectable result.

**Architecture:** A pure trace helper creates request IDs, sanitizes anchor identity, and summarizes candidate state. The completion controller owns request lifetime and emits trace events at live-tree, transport, stream, cancellation, and popup boundaries. Existing session behavior remains unchanged.

**Tech Stack:** TypeScript, Vitest, Plasmo, pnpm

## Global Constraints

- Never log document text, generated candidate text, knowledge content, credentials, or request payloads.
- Diagnostics remain enabled only on completion playground debug pages.
- The session reducer and completion behavior remain unchanged.
- Every behavior change follows red-green TDD.

---

### Task 1: Pure request trace helper

**Files:**
- Create: `apps/extension/src/completion/request-trace.ts`
- Create: `apps/extension/src/completion/request-trace.test.ts`

**Interfaces:**
- Produces: `createRequestTraceId(sessionId: string, revision: number, ordinal: number): string`
- Produces: `sanitizeAnchor(anchor: string): { digest: string; structuralPrefix: string }`
- Produces: `summarizeCandidates(candidates): { total: number; terminal: number; incomplete: number; selectable: number }`

- [ ] **Step 1: Write failing tests for stable IDs, sanitized anchors, and candidate counts**

```ts
expect(createRequestTraceId("session", 4, 2)).toBe("session:4:2")
expect(JSON.stringify(sanitizeAnchor("1:13:13:secret body"))).not.toContain("secret body")
expect(summarizeCandidates([{ terminal: true, selectable: true }, { terminal: false, selectable: false }]))
  .toEqual({ total: 2, terminal: 1, incomplete: 1, selectable: 1 })
```

- [ ] **Step 2: Run the focused test and verify it fails because the module does not exist**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/request-trace.test.ts`

- [ ] **Step 3: Implement deterministic FNV-1a anchor hashing and candidate aggregation**

```ts
export const createRequestTraceId = (sessionId: string, revision: number, ordinal: number) =>
  `${sessionId}:${revision}:${ordinal}`
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/request-trace.test.ts`

- [ ] **Step 5: Commit the helper and tests**

```powershell
git add -- apps/extension/src/completion/request-trace.ts apps/extension/src/completion/request-trace.test.ts
git commit -m "test(extension): define completion request traces"
```

### Task 2: Controller causal tracing

**Files:**
- Modify: `apps/extension/src/completion/controller.ts`
- Modify: `apps/extension/src/completion/controller.test.ts`

**Interfaces:**
- Consumes: all exports from `request-trace.ts`
- Produces debug events: `request-created`, `request-aborted`, `tree-flush-start`, `tree-flush-complete`, `caret-located`, `disclosure-ready`, `transport-start`, `stream-event`, `stream-complete`, `stream-failed`, `popup-loading`, `popup-render`, and `popup-close`.

- [ ] **Step 1: Add a failing controller test that captures debug events for one successful stream**

```ts
expect(events.filter(event => event.data.requestId === requestId).map(event => event.name))
  .toEqual(expect.arrayContaining(["request-created", "transport-start", "stream-complete"]))
expect(JSON.stringify(events)).not.toContain("generated candidate text")
```

- [ ] **Step 2: Run the focused controller test and verify the expected trace events are absent**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/controller.test.ts`

- [ ] **Step 3: Add request ordinal/lifetime state and emit privacy-safe boundary events**

```ts
let requestOrdinal = 0
let activeTrace: { requestId: string; abortReason?: string } | undefined
```

Wrap aborts in `abortActiveRequest(reason)` and popup calls in traced helpers so every cancellation and close records its direct reason. Stream envelope diagnostics include only phase, event type, candidate ID, and sequence.

- [ ] **Step 4: Add failing tests for `anchor-changed`, `superseded`, failure, and empty-stream summaries, then implement each reason**

Run after each red-green cycle: `pnpm --filter @browser-distill/extension test -- src/completion/controller.test.ts`

- [ ] **Step 5: Run all extension tests and typecheck**

Run: `pnpm --filter @browser-distill/extension test`

Run: `pnpm --filter @browser-distill/extension typecheck`

- [ ] **Step 6: Commit controller tracing**

```powershell
git add -- apps/extension/src/completion/controller.ts apps/extension/src/completion/controller.test.ts
git commit -m "feat(extension): trace completion request lifecycle"
```

### Task 3: Production verification and package

**Files:**
- Modify if required by regression coverage: `apps/extension/src/runtime-dependencies.test.ts`

**Interfaces:**
- Consumes: production extension build.
- Produces: an unpacked Chrome MV3 extension under `apps/extension/build/chrome-mv3-prod`.

- [ ] **Step 1: Run the complete extension suite and typecheck from a clean request-tracing implementation**

Run: `pnpm --filter @browser-distill/extension test`

Run: `pnpm --filter @browser-distill/extension typecheck`

- [ ] **Step 2: Build the production extension**

Run: `pnpm --filter @browser-distill/extension build`

- [ ] **Step 3: Verify the production content script contains no Plasmo HMR markers**

```powershell
rg -l '__plasmo_cs_reload__|__plasmo_hmr_proxy__' apps/extension/build/chrome-mv3-prod -g '*.js'
```

Expected: no output.

- [ ] **Step 4: Verify the worktree contains no unintended changes and report the production loading path**

Run: `git status --short`

Expected unrelated user changes remain untouched: `apps/web/next-env.d.ts`, `.superpowers/brainstorm/codex-20260726-doc-suggest/`, and `tmp/`.
