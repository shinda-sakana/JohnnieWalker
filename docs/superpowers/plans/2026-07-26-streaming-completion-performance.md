# Streaming Completion Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the first selectable 50-100-code-point completion candidate within a local-development P95 target of 2,000 ms, then expand the trie with tool-enabled streamed branches.

**Architecture:** A tab-scoped local PageContext index precomputes bounded seed context and exposes structured tools for later expansion. One prediction family runs a tool-free `fast-seed` stream followed by an independent tool-enabled `branch-expand` stream; validated NDJSON events travel through a Chrome runtime port and incrementally update the existing trie.

**Tech Stack:** TypeScript, Zod, AI SDK, Next.js route handlers, Chrome MV3 runtime ports, Plasmo, Vitest, React completion playground.

## Global Constraints

- Measure from prediction request start to the first selectable terminal candidate; local-development P95 must be no more than 2,000 ms.
- A selectable candidate contains 50-100 Unicode code points and has received a valid terminal event.
- Never repair partial JSON; buffer network bytes until a complete NDJSON line exists, then validate the whole event.
- `fast-seed` has no tools and does not wait for PageContext readiness.
- `branch-expand` starts after the seed terminal and may access PageContext and Knowledge Skills.
- PageContext is tab-scoped, deterministic, untrusted, and never persisted as a Knowledge Skill.
- Matching input may retain mappable stream branches; caret movement, mismatch, selection, and disconnect cancel stale request families.
- Expansion failure preserves terminal candidates and does not flash the loading popup.
- Preserve existing editor insertion compatibility, IME behavior, full-candidate ordering, and one-second idle trigger.

---

### Task 1: Shared streaming contracts and NDJSON codec

**Files:**
- Modify: `packages/shared/src/completion.ts`
- Create: `packages/shared/src/completion-stream.ts`
- Create: `packages/shared/src/completion-stream.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces: `CompletionStreamEvent`, `CompletionStreamEnvelope`, `CompletionStreamRequest`, and their Zod schemas.
- Produces: `encodeCompletionEvent(event): string` and `createNdjsonDecoder(onEvent): { push(chunk): void; finish(): void }`.

- [ ] **Step 1: Write failing contract and arbitrary-chunk tests**

Cover `candidate-start`, `append`, `fork`, `terminal`, `candidate-error`, `phase-complete`, and `request-error`. Feed encoded Unicode events one byte at a time and assert exact decoded objects. Assert malformed lines, trailing incomplete lines, negative sequence values, and invalid Unicode offsets fail.

```ts
const events = [
  { type: "candidate-start", candidateId: "c1", baseRevision: 2 },
  { type: "append", candidateId: "c1", sequence: 1, text: "评审结论😀" },
  { type: "terminal", candidateId: "c1", sequence: 2 },
] satisfies CompletionStreamEvent[]
```

- [ ] **Step 2: Run shared tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- src/completion-stream.test.ts`

Expected: FAIL because the schemas and decoder do not exist.

- [ ] **Step 3: Implement strict schemas and newline codec**

Use a discriminated union on `type`. Scope every transport event in `CompletionStreamEnvelope` with `sessionId`, `requestFamilyId`, `anchorFingerprint`, `pageContextVersion`, `trieRevision`, and `phase`. Use `TextDecoder` with `{ stream: true }`, retain only the final incomplete line, cap buffered text at 64 KiB, and parse complete non-empty lines with the envelope schema.

- [ ] **Step 4: Run shared package tests and typecheck**

Run: `pnpm --filter @browser-distill/shared test && pnpm --filter @browser-distill/shared typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add packages/shared/src
git commit -m "feat(completion): define streaming event protocol"
```

### Task 2: Tab-scoped PageContext index

**Files:**
- Create: `apps/extension/src/completion/page-context.ts`
- Create: `apps/extension/src/completion/page-context.test.ts`
- Modify: `apps/extension/src/completion/editor.ts`
- Modify: `apps/extension/src/completion/native-adapters.ts`
- Modify: `apps/extension/src/completion/native-adapters.test.ts`

**Interfaces:**
- Produces: `PageContextSnapshot { version; pageTitle; outline; nodes; activePath; activeSummary; caretNeighborhood; recentEdits }`.
- Produces: `createPageContextIndexer({ readDocument, observeMutations, debounceMs }): PageContextIndexer`.
- Adds optional adapter method: `readPageStructure?(): PageStructure` so site adapters can provide stable IDs without coupling the indexer to editor-specific DOM.

- [ ] **Step 1: Write failing full-build and incremental-update tests**

Use a three-section fixture with stable node IDs. Assert initial outline/path construction, bounded caret neighborhood, immediate input patch version increment, debounced dirty-node reconciliation, recent-edit cap, and full rebuild after a stable ID disappears.

- [ ] **Step 2: Run PageContext tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/page-context.test.ts`

Expected: FAIL because `createPageContextIndexer` is missing.

- [ ] **Step 3: Implement deterministic indexing**

Keep the index entirely in memory. Bound summaries and text fields before storing them. Apply adapter-originated edits synchronously, debounce mutation reconciliation, and classify whether a version change affects `activePath` or `caretNeighborhood` so callers can decide whether to cancel a stream.

- [ ] **Step 4: Add native/contenteditable structure readers**

Native controls expose one stable editor node plus their current value. Contenteditable adapters traverse block-level children, prefer existing editor node IDs, and fall back to structural path plus a short content digest. Do not add model calls or persistence.

- [ ] **Step 5: Run focused extension tests and typecheck**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/page-context.test.ts src/completion/native-adapters.test.ts && pnpm --filter @browser-distill/extension typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add apps/extension/src/completion/page-context.ts apps/extension/src/completion/page-context.test.ts apps/extension/src/completion/editor.ts apps/extension/src/completion/native-adapters.ts apps/extension/src/completion/native-adapters.test.ts
git commit -m "feat(completion): index ephemeral page context"
```

### Task 3: Tool-free fast-seed model stream

**Files:**
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`
- Create: `apps/web/src/server/completion-stream.ts`
- Create: `apps/web/src/server/completion-stream.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `buildFastSeedPrompt(input, fastContext): string`.
- Produces: `CompletionStreamingModel.streamSeed(prompt, signal): AsyncIterable<CompletionStreamEvent>`.
- Produces: server normalizer that converts provider text deltas into validated `candidate-start`, `append`, and `terminal` events.

- [ ] **Step 1: Write failing fast prompt and stream-normalizer tests**

Assert the prompt requests exactly one 50-100-code-point continuation, includes only bounded FastContext, contains no Knowledge Skill discovery instruction, and treats page content as untrusted. Stream provider chunks split inside Unicode and delimiters; assert one start, contiguous append events, and terminal only after valid length.

- [ ] **Step 2: Run server/shared focused tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- src/prompt.test.ts && pnpm --filter @browser-distill/web test -- src/server/completion-stream.test.ts src/server/model.test.ts`

Expected: FAIL because the seed prompt and streaming model method are absent.

- [ ] **Step 3: Implement the seed prompt and AI SDK text stream**

Use AI SDK `streamText` with the configured DeepSeek chat model, no tools, low generation budget sufficient for one candidate, and an AbortSignal. Prompt the provider to emit continuation text only, not JSON. The normalizer emits bounded append chunks, accumulates by Unicode code point, rejects control characters, and emits terminal only for 50-100 code points.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/shared test -- src/prompt.test.ts && pnpm --filter @browser-distill/web test -- src/server/completion-stream.test.ts src/server/model.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add packages/shared/src/prompt.ts packages/shared/src/prompt.test.ts apps/web/src/server/completion-stream.ts apps/web/src/server/completion-stream.test.ts apps/web/src/server/model.ts apps/web/src/server/model.test.ts
git commit -m "feat(completion): stream tool-free seed candidate"
```

### Task 4: Streaming API and request-family orchestration

**Files:**
- Create: `apps/web/src/server/completion-stream-service.ts`
- Create: `apps/web/src/server/completion-stream-service.test.ts`
- Create: `apps/web/src/app/api/completions/stream/route.ts`
- Create: `apps/web/src/app/api/completions/stream/route.test.ts`
- Modify: `apps/web/src/server/runtime.ts`

**Interfaces:**
- Produces: `streamCompletion(input, signal): ReadableStream<Uint8Array>`.
- Route: `POST /api/completions/stream`, response `application/x-ndjson; charset=utf-8`, `Cache-Control: no-store`.

- [ ] **Step 1: Write failing service and route tests**

Assert origin validation matches the existing completion route, invalid requests return JSON errors before streaming begins, valid requests emit scoped envelopes, abort cancels the model iterator, the first terminal triggers expansion orchestration, and expansion failure emits a phase error without invalidating the seed.

- [ ] **Step 2: Run route/service tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/completion-stream-service.test.ts src/app/api/completions/stream/route.test.ts`

Expected: FAIL because the service and route do not exist.

- [ ] **Step 3: Implement seed-only orchestration behind the streaming route**

Initially emit the fast-seed phase and a `phase-complete` event. Keep the existing non-streaming `/api/completions` route operational during migration. Encode each envelope with `encodeCompletionEvent`; close cleanly on success and error the stream only before any terminal candidate exists.

- [ ] **Step 4: Run Web tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/completion-stream-service.test.ts src/app/api/completions/stream/route.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/server/completion-stream-service.ts apps/web/src/server/completion-stream-service.test.ts apps/web/src/app/api/completions/stream apps/web/src/server/runtime.ts
git commit -m "feat(completion): expose streaming prediction route"
```

### Task 5: Chrome runtime port transport

**Files:**
- Create: `apps/extension/src/completion/stream-port.ts`
- Create: `apps/extension/src/completion/stream-port.test.ts`
- Modify: `apps/extension/src/background.ts`
- Modify: `apps/extension/src/completion/message.ts`
- Modify: `apps/extension/src/completion/message.test.ts`

**Interfaces:**
- Produces: `createCompletionStreamClient(connect): CompletionStreamClient` with `start(input, handlers, signal)`.
- Background port name: `browser-distill:completion-stream`.
- Port messages: `{ type: "start", requestId, input }`, `{ type: "event", requestId, envelope }`, `{ type: "error", requestId, message }`, `{ type: "complete", requestId }`, `{ type: "cancel", requestId }`.

- [ ] **Step 1: Write failing port lifecycle tests**

Use paired fake ports. Assert start forwards NDJSON events in order, AbortSignal posts cancel and aborts fetch, disconnect aborts every request owned by that port, different ports cannot cancel each other, and a malformed server line becomes one request error.

- [ ] **Step 2: Run port tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/stream-port.test.ts src/completion/message.test.ts`

Expected: FAIL because the port client and background handler are missing.

- [ ] **Step 3: Implement client and background port handler**

Background fetches `/api/completions/stream`, checks status before reading the body, feeds bytes into the shared NDJSON decoder, and forwards validated envelopes. Preserve the old message handler until the controller migration is complete.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/stream-port.test.ts src/completion/message.test.ts && pnpm --filter @browser-distill/extension typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/completion/stream-port.ts apps/extension/src/completion/stream-port.test.ts apps/extension/src/background.ts apps/extension/src/completion/message.ts apps/extension/src/completion/message.test.ts
git commit -m "feat(completion): stream events through runtime port"
```

### Task 6: Streaming trie assembly and disabled previews

**Files:**
- Create: `apps/extension/src/completion/streaming-trie.ts`
- Create: `apps/extension/src/completion/streaming-trie.test.ts`
- Modify: `apps/extension/src/completion/trie.ts`
- Modify: `apps/extension/src/completion/session.ts`
- Modify: `apps/extension/src/completion/session.test.ts`
- Modify: `apps/extension/src/completion/popup.ts`
- Modify: `apps/extension/src/completion/popup.test.ts`

**Interfaces:**
- Produces: `StreamingCandidate { id; text; terminal; selectable; sourceRank }`.
- Produces: `StreamingTrieAssembler.apply(event, currentRevision): ApplyResult` and `pruneByConsumedText(text): void`.
- Changes popup rows to include `selectable` and `generating` while preserving complete-candidate ordering.

- [ ] **Step 1: Write failing assembler and UI tests**

Assert append previews are visible but numeric, pointer, and Enter selection are ignored; terminal at 49 or 101 code points fails candidate validation; terminal at 50 becomes selectable immediately; Unicode fork offset copies the correct prefix; duplicates are idempotent; bounded future sequences reorder; pruned-branch events are rejected while retained branches continue.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/streaming-trie.test.ts src/completion/session.test.ts src/completion/popup.test.ts`

Expected: FAIL because streamed candidate state is unsupported.

- [ ] **Step 3: Implement the assembler and session events**

Add session events for stream opened, stream event received, phase failed, and stream closed. Keep terminal candidates in the trie on expansion failure. Cancel or replace only when request identity no longer matches. Selection functions must reject nonterminal candidate IDs.

- [ ] **Step 4: Render disabled previews accessibly**

Set `aria-disabled="true"` for generating rows, show a small generating marker, omit numeric shortcut activation for disabled rows, and retain arrow movement across visible rows without allowing confirmation. Do not show the global loading popup when at least one row exists.

- [ ] **Step 5: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/streaming-trie.test.ts src/completion/session.test.ts src/completion/popup.test.ts && pnpm --filter @browser-distill/extension typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add apps/extension/src/completion/streaming-trie.ts apps/extension/src/completion/streaming-trie.test.ts apps/extension/src/completion/trie.ts apps/extension/src/completion/session.ts apps/extension/src/completion/session.test.ts apps/extension/src/completion/popup.ts apps/extension/src/completion/popup.test.ts
git commit -m "feat(completion): assemble streamed trie candidates"
```

### Task 7: Controller migration and PageContext request payload

**Files:**
- Modify: `packages/shared/src/completion-stream.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Modify: `apps/extension/src/completion/controller.test.ts`
- Modify: `apps/extension/src/completion/site-adapters.ts`

**Interfaces:**
- Consumes: `CompletionStreamClient`, `PageContextIndexer`, and `StreamingTrieAssembler`.
- Completion request includes bounded `fastContext`, request-family identity, context version, and trie revision.

- [ ] **Step 1: Write failing controller concurrency tests**

Assert a prediction opens one stream after the existing one-second idle delay; matching input prunes locally without cancel when events remain mappable; mismatch, relocation, selection, and deactivation abort the family; active-section PageContext changes cancel while unrelated section changes do not; selected terminal text inserts through the existing adapter transaction.

- [ ] **Step 2: Run controller tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/controller.test.ts`

Expected: FAIL because the controller still awaits one complete response.

- [ ] **Step 3: Inject stream client and indexer into the controller**

Replace the one-shot completion dependency with event handlers. Preserve request revision checks, internal insertion suppression, IME baselines, debug events, and the old provider only as an explicit playground compatibility adapter until Task 9 migrates fixtures.

- [ ] **Step 4: Run controller and adapter tests**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/controller.test.ts src/completion/site-adapters.test.ts src/completion/native-adapters.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add packages/shared/src/completion-stream.ts apps/extension/src/completion/controller.ts apps/extension/src/completion/controller.test.ts apps/extension/src/completion/site-adapters.ts
git commit -m "feat(completion): consume streamed prediction families"
```

### Task 8: Tool-enabled branch expansion

**Files:**
- Modify: `apps/web/src/server/completion-stream.ts`
- Modify: `apps/web/src/server/completion-stream.test.ts`
- Modify: `apps/web/src/server/completion-stream-service.ts`
- Modify: `apps/web/src/server/completion-stream-service.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `PageContextToolbox` with `getPageOutline`, `readPageNode`, `readCaretNeighborhood`, `searchPageText`, and `getRecentEdits`.
- Produces: `streamExpansion(seed, trieSummary, pageContextToolbox, skillToolbox, signal)`.

- [ ] **Step 1: Write failing expansion tests**

Assert expansion starts only after seed terminal, can list/read Knowledge Skills and PageContext paths, emits fork events with valid Unicode offsets, produces 4-9 additional unique terminal candidates, records actually read Skill sources, and emits an isolated phase error when tools or generation fail.

- [ ] **Step 2: Run expansion tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/completion-stream.test.ts src/server/completion-stream-service.test.ts src/server/model.test.ts`

Expected: FAIL because expansion streaming and PageContext tools are absent.

- [ ] **Step 3: Implement expansion agent and event normalization**

Use a separate ToolLoopAgent request after the seed. Expose PageContext and Knowledge Skill tools with bounded outputs. Require newline events or another provider-safe text protocol, normalize server-side, validate parent IDs and fork offsets against the known seed/trie, and stop after 10 total terminal candidates or the configured step limit.

- [ ] **Step 4: Run Web tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/completion-stream.test.ts src/server/completion-stream-service.test.ts src/server/model.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/server/completion-stream.ts apps/web/src/server/completion-stream.test.ts apps/web/src/server/completion-stream-service.ts apps/web/src/server/completion-stream-service.test.ts apps/web/src/server/model.ts apps/web/src/server/model.test.ts
git commit -m "feat(completion): expand streamed branches with tools"
```

### Task 9: Playground fault injection and latency telemetry

**Files:**
- Modify: `apps/completion-dev/src/bridge.ts`
- Modify: `apps/completion-dev/src/bridge.test.ts`
- Modify: `apps/completion-dev/src/components/ScenarioControls.tsx`
- Modify: `apps/completion-dev/src/scenarios.ts`
- Modify: `apps/completion-dev/src/assertions.ts`
- Modify: `apps/completion-dev/src/assertions.test.ts`
- Modify: `apps/extension/src/completion/playground-provider.ts`
- Modify: `apps/extension/src/completion/playground-provider.test.ts`
- Create: `apps/extension/src/completion/latency.ts`
- Create: `apps/extension/src/completion/latency.test.ts`
- Create: `apps/completion-dev/scripts/measure-real-stream.mjs`
- Modify: `apps/completion-dev/package.json`

**Interfaces:**
- Adds deterministic controls for first-token delay, per-chunk delay, chunk size, out-of-order delivery, interruption, and expansion-tool delay.
- Produces `summarizeLatency(samples): { p50; p95; count; misses }`.
- Adds `pnpm --filter @browser-distill/completion-dev measure:real-stream -- --samples 20` for separately labeled real-model measurements.

- [ ] **Step 1: Write failing deterministic stream and percentile tests**

Assert fixtures generate the configured event timing and faults, protocol errors appear in diagnostics, terminal candidates survive expansion interruption, and literal latency samples calculate nearest-rank P50/P95 plus 2,000-ms misses.

- [ ] **Step 2: Run playground and extension tests and verify RED**

Run: `pnpm --filter @browser-distill/completion-dev test && pnpm --filter @browser-distill/extension test -- src/completion/playground-provider.test.ts src/completion/latency.test.ts`

Expected: FAIL because stream fault controls and latency summaries do not exist.

- [ ] **Step 3: Implement controls, logging, and assertions**

Emit `context-ready`, `request-open`, `first-byte`, `first-preview`, `first-terminal`, `expand-complete`, tool-duration, token-usage, cancellation, and protocol-error diagnostics. Display P50/P95 and mark the local SLA assertion failed when P95 exceeds 2,000 ms.

The measurement script sends sequential requests to `http://127.0.0.1:3000/api/completions/stream`, records the first terminal envelope with `performance.now()`, prints JSON containing sample count, P50, P95, misses, and individual durations, and exits nonzero only for transport/protocol failure. It labels output `mode: "real-model"` and never treats deterministic fixtures as provider measurements.

- [ ] **Step 4: Run both package suites and typechecks**

Run: `pnpm --filter @browser-distill/completion-dev test && pnpm --filter @browser-distill/completion-dev typecheck && pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/extension typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/completion-dev apps/extension/src/completion/playground-provider.ts apps/extension/src/completion/playground-provider.test.ts apps/extension/src/completion/latency.ts apps/extension/src/completion/latency.test.ts
git commit -m "feat(completion): measure streaming latency scenarios"
```

### Task 10: Full verification and migration cleanup

**Files:**
- Modify only files required to remove the old one-shot completion path after all callers use streaming.

**Interfaces:**
- Verifies shared contracts, Web streaming, extension transport/UI, PageContext, playground faults, and Chrome MV3 output as one system.

- [ ] **Step 1: Remove unused one-shot completion plumbing**

Use `rg "createCompletionMessageClient|document-completion|CompletionResponse" apps/extension/src` to identify callers. Remove the legacy handler only when no production caller remains; retain compatibility types only if another shipped surface uses them.

- [ ] **Step 2: Run the complete monorepo test suite**

Run: `pnpm test`

Expected: all packages PASS with zero failed tests.

- [ ] **Step 3: Run complete typecheck and build**

Run: `pnpm typecheck && pnpm build`

Expected: both commands exit 0 and the Chrome MV3 build contains the streaming background handler.

- [ ] **Step 4: Run deterministic performance acceptance**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/latency.test.ts`

Expected: a 100-sample deterministic fixture reports `first_terminal_ms` P95 at most 2,000 ms.

With the Web development service running and a configured model, run: `pnpm --filter @browser-distill/completion-dev measure:real-stream -- --samples 20`.

Expected: JSON labeled `mode: "real-model"` reports P50/P95 and every duration. Record an SLA miss when P95 exceeds 2,000 ms; do not replace it with deterministic numbers.

- [ ] **Step 5: Inspect final repository state**

Run: `git diff --check`, `git status --short`, and `git log --oneline -12`.

Expected: no whitespace errors; user-owned unrelated changes remain unstaged; implementation commits are present in task order.

- [ ] **Step 6: Commit cleanup if required**

```powershell
git add apps/extension/src/completion/message.ts apps/extension/src/completion/message.test.ts apps/extension/src/background.ts
git commit -m "refactor(completion): retire one-shot prediction path"
```

Do not create an empty commit when no cleanup is necessary.
