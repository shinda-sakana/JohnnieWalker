# Incremental Branch Streaming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stream branch candidates into the completion popup as soon as their text arrives, while keeping each branch muted and unselectable until its terminal boundary.

**Architecture:** Replace the batch `expand(): Promise<string[]>` boundary with `streamExpansion(): AsyncIterable<string>`. A focused incremental JSONL parser converts partial provider text into candidate preview and terminal records; the completion service maps those records to the existing fork/append/terminal protocol, so the extension transport and trie remain provider-independent.

**Tech Stack:** TypeScript, AI SDK 7 `ToolLoopAgent.stream`, async iterables, Vitest, existing NDJSON completion protocol.

## Global Constraints

- The seed candidate remains available and selectable while branches generate.
- Incomplete branches are visible, muted, unnumbered, and unselectable.
- Only a non-empty terminal branch is selectable by pointer, Enter, or number key.
- Candidate length of 50-100 Unicode code points is model guidance, not an acceptance boundary.
- Malformed or duplicate candidates never remove prior valid candidates.
- Cancellation preserves terminal candidates already merged into the current trie.

---

### Task 1: Incremental Expansion JSONL Parser

**Files:**
- Create: `apps/web/src/server/completion-expansion-stream.ts`
- Test: `apps/web/src/server/completion-expansion-stream.test.ts`

**Interfaces:**
- Consumes: `AsyncIterable<string>` provider chunks.
- Produces: `parseExpansionJsonl(chunks): AsyncGenerator<{ type: "preview"; candidateIndex: number; text: string } | { type: "terminal"; candidateIndex: number; text: string } | { type: "candidate-error"; candidateIndex: number; message: string }>`.

- [ ] **Step 1: Write failing tests for arbitrary chunk boundaries and gray previews**

```ts
it("emits previews before a JSONL candidate becomes terminal", async () => {
  const events = await collect(parseExpansionJsonl(chunks([
    '{"text":"first bra',
    'nch"}\n{"text":"second"}\n',
  ])))
  expect(events).toContainEqual({ type: "preview", candidateIndex: 0, text: "first bra" })
  expect(events).toContainEqual({ type: "terminal", candidateIndex: 0, text: "first branch" })
  expect(events).toContainEqual({ type: "terminal", candidateIndex: 1, text: "second" })
})
```

- [ ] **Step 2: Run the parser test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- completion-expansion-stream.test.ts`

Expected: FAIL because `parseExpansionJsonl` does not exist.

- [ ] **Step 3: Implement bounded incremental parsing**

Implement a parser that buffers at most 64 KiB, extracts the partial JSON string value after `{"text":"`, decodes complete JSON escapes without exposing an incomplete escape, emits only changed preview text, and emits terminal only after a complete newline-delimited object parses to a non-empty string. Emit a candidate-local error for malformed completed lines and continue with the next line.

- [ ] **Step 4: Add duplicate, malformed, Unicode, and interrupted-line tests**

```ts
expect(terminals.map(event => event.text)).toEqual(["候选一", "候选二"])
expect(events.filter(event => event.type === "candidate-error")).toHaveLength(1)
```

- [ ] **Step 5: Run parser tests and commit**

Run: `pnpm --filter @browser-distill/web test -- completion-expansion-stream.test.ts`

Expected: PASS.

Commit: `feat(completion): parse branch previews incrementally`

### Task 2: Stream Tool-Enabled Model Expansion

**Files:**
- Modify: `apps/web/src/server/model.ts`
- Test: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Consumes: the existing seed, page tools, Knowledge Skill tools, and `AbortSignal`.
- Produces: `streamExpansion(input, toolbox, signal): AsyncIterable<string>` containing JSONL provider text.

- [ ] **Step 1: Replace the batch expansion test with a failing stream test**

```ts
agentStream.mockResolvedValue({ textStream: chunks(['{"text":"one"}\n', '{"text":"two"}\n']) })
const received = await collect(gateway.streamExpansion({ seed: "seed" }, toolbox, abort.signal))
expect(received).toEqual(['{"text":"one"}\n', '{"text":"two"}\n'])
expect(agentStream).toHaveBeenCalledWith(expect.objectContaining({ abortSignal: abort.signal }))
```

- [ ] **Step 2: Run the model test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- model.test.ts`

Expected: FAIL because the gateway exposes only batch `expand` and calls `agent.generate`.

- [ ] **Step 3: Implement `ToolLoopAgent.stream` expansion**

Keep the existing PageContext and Knowledge Skill tools. Change instructions to require one `{"text":"..."}` JSON object per line, no array, no Markdown, and immediate completion of the highest-confidence branch first. Iterate `result.textStream` and yield chunks without buffering. Preserve the existing abort signal and step-count bound.

- [ ] **Step 4: Run model tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- model.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

Commit: `feat(completion): stream tool-enabled branch output`

### Task 3: Map Expansion Previews Into Trie Events

**Files:**
- Modify: `apps/web/src/server/completion-stream-service.ts`
- Test: `apps/web/src/server/completion-stream-service.test.ts`
- Test: `apps/extension/src/completion/streaming-trie.test.ts`
- Test: `apps/extension/src/completion/popup.test.ts`

**Interfaces:**
- Consumes: `model.streamExpansion()` and `parseExpansionJsonl()` records.
- Produces: existing scoped `branch-expand` envelopes with fork, append, terminal, candidate-error, and phase-complete events.

- [ ] **Step 1: Write a failing service timing test**

Use a controllable async iterable. Release the first partial branch chunk and assert the service yields a fork plus append before the provider finishes. Release its newline and assert terminal follows. Then release a second branch and assert it appears without replacing the first.

- [ ] **Step 2: Run service tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts`

Expected: FAIL because the service awaits the batch expansion promise.

- [ ] **Step 3: Implement preview-to-protocol mapping**

Assign stable IDs `branch-1` through `branch-9`. On the first preview, compute the Unicode fork offset against the seed, emit fork, then append the current suffix. On later previews, append only the text delta. On terminal, append any remaining delta and emit terminal. Deduplicate terminal full texts against the seed and prior branches; isolate malformed candidates with candidate-error. Emit phase-complete after the provider stream ends.

- [ ] **Step 4: Verify incomplete and terminal UI semantics**

Extend trie and popup assertions so preview branches have `selectable: false`, `generating: true`, muted styling, and no shortcut; terminal branches have `selectable: true`, `generating: false`, and shortcuts for the first three selectable rows.

- [ ] **Step 5: Run focused and full verification**

Run:

```powershell
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
```

Expected: all commands exit 0 with no failing tests.

- [ ] **Step 6: Commit and restart development runtimes**

Commit: `feat(completion): reveal streamed branches progressively`

Restart the Web development server to replace its cached runtime singleton. Confirm the Plasmo watcher rebuilt `apps/extension/build/chrome-mv3-dev/editor-suggestions.*.js`, then refresh the playground tab so the updated content script is injected.

