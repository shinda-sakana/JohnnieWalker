# Live Document Tree Completion Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every tab one mutable DOM-aware text tree shared by distillation and completion, strictly prepare structural and grep-loaded knowledge context before generation, and replace tool-enabled expansion with two concurrent tool-free branch streams.

**Architecture:** The document-reader package owns a serializable `LiveDocumentTree`; the extension background owns exactly one instance per `tabId`, while frame content scripts publish captures, mutations, and caret locations. The Web server converts a caret disclosure into representative model-generated grep terms, loads at most three complete Knowledge Skills, then runs one fast and two concurrent tool-free text streams over the same immutable prepared context.

**Tech Stack:** TypeScript, Chrome MV3/Plasmo messaging, MutationObserver, AI SDK 7 `generateText`/`streamText`, Zod, Vitest, existing NDJSON completion protocol and trie.

## Global Constraints

- One browser tab has exactly one active mutable tree; frame scripts never own parallel trees.
- Initial structural disclosure is depth 3 and preserves DOM tag, role, safe attributes, parent/children, Shadow DOM, and iframe boundaries.
- Ordinary edits and mutations apply node patches; only navigation or unmappable document-root replacement replaces the tree.
- Distillation and completion read the same tree identity, version, stable node IDs, and current content.
- No completion model call starts before tree patch flush, caret disclosure, retrieval-term generation, grep, and full Skill loading complete.
- Retrieval terms come from a tool-free model request over prepared structural context.
- Grep selects at most three Skills; every file in each selected current Skill version is disclosed in full.
- Fast, branch-1, and branch-2 use tool-free text streams over one `PreparedCompletionContext`.
- Branches start concurrently after fast terminal. A failed branch is not replaced.
- Candidate order remains seed, branch-1, branch-2; incomplete rows remain muted and unselectable.
- Existing unrelated changes in `apps/web/next-env.d.ts`, `.superpowers/brainstorm/`, and `tmp/` must remain untouched.

---

### Task 1: Mutable Live Tree Core and Depth-Three Disclosure

**Files:**
- Create: `packages/document-reader/src/live-tree/live-tree.ts`
- Create: `packages/document-reader/src/live-tree/disclosure.ts`
- Create: `packages/document-reader/src/live-tree/live-tree.test.ts`
- Modify: `packages/document-reader/src/contracts.ts`
- Modify: `packages/document-reader/src/index.ts`

**Interfaces:**
- Consumes: existing `CaptureDocument`, `CaptureNode`, `Boundary`, and snapshot safe-attribute rules.
- Produces: `LiveTreeNode`, `LiveTreeState`, `LiveTreePatch`, `CaretLocator`, `CaretDisclosure`, `createLiveDocumentTree(initial)`, `buildInitialDisclosure(state, 3)`, and `buildCaretDisclosure(state, locator)`.

- [ ] **Step 1: Write failing tree identity and patch tests**

Add literal fixtures and assertions equivalent to:

```ts
const tree = createLiveDocumentTree(capture)
const identity = tree.state().treeId
const paragraphId = tree.findByDomPath([0, 1])!.id

tree.applyPatches([
  { type: "updateText", nodeId: paragraphId, directText: "updated" },
  { type: "insertNode", parentId: paragraphId, index: 0, node: child },
])

expect(tree.state().treeId).toBe(identity)
expect(tree.state().version).toBe(2)
expect(tree.node(paragraphId)?.directText).toBe("updated")
```

Cover `removeNode`, `moveNode`, `updateAttributes`, deterministic sibling ordering, aggregate-text/stat recomputation, unknown-node rejection without partial mutation, and `replaceDocument` producing a new tree ID.

- [ ] **Step 2: Write failing disclosure tests**

Assert depth-three output excludes depth-four bodies but includes omission metadata. Assert caret disclosure contains the complete ancestor chain, active node, before/after text, bounded siblings, necessary children, tag, role, attributes, and boundary metadata.

```ts
expect(buildInitialDisclosure(tree.state(), 3).nodes.map(node => node.depth)).not.toContain(4)
expect(buildCaretDisclosure(tree.state(), locator)).toMatchObject({
  activeNodeId: paragraphId,
  ancestors: [{ tag: "body" }, { tag: "main", role: "main" }],
  caret: { before: "before", after: "after" },
})
```

- [ ] **Step 3: Run the focused test and verify RED**

Run: `pnpm --filter @browser-distill/document-reader test -- live-tree.test.ts`

Expected: FAIL because the live-tree modules and contracts do not exist.

- [ ] **Step 4: Implement the minimal mutable tree**

Define normalized serializable types:

```ts
export type LiveTreeNode = {
  id: string
  parentId?: string
  childIds: string[]
  domPath: number[]
  tag: string
  role?: string
  attributes: Record<string, string>
  boundary?: Boundary
  directText: string
  aggregateText: string
  stats: { childCount: number; textChars: number }
}

export type LiveTreeState = {
  treeId: string
  version: number
  title: string
  url: string
  rootId: string
  nodes: Record<string, LiveTreeNode>
}
```

Use one cloned draft per patch batch and commit only after every patch validates. Reuse the existing excluded-tag, safe-attribute, role, boundary, and sensitive-value behavior rather than inventing a second normalization policy. Derive stable IDs from parent stable ID, semantic identity, and sibling occurrence; never derive IDs from mutable text.

- [ ] **Step 5: Implement pure disclosures**

`buildInitialDisclosure` walks exactly three edges beneath the root and emits explicit `{ omittedChildCount }`. `buildCaretDisclosure` validates `treeId`, version-independent node identity, and Unicode caret offset; it returns ancestors, active node, preceding/following siblings, immediate children, initial-outline paths, and bounded recent edits without copying the full tree.

- [ ] **Step 6: Run package verification**

Run:

```powershell
pnpm --filter @browser-distill/document-reader test
pnpm --filter @browser-distill/document-reader typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add packages/document-reader/src
git commit -m "feat(document-reader): add mutable live document tree"
```

---

### Task 2: One Tree Host per Tab and Cross-Frame Patch Routing

**Files:**
- Create: `apps/extension/src/live-tree/tab-tree-host.ts`
- Create: `apps/extension/src/live-tree/tab-tree-host.test.ts`
- Create: `apps/extension/src/live-tree/messages.ts`
- Modify: `apps/extension/src/background.ts`
- Modify: `apps/extension/package.json`

**Interfaces:**
- Consumes: `LiveTreeState`, `LiveTreePatch`, `CaretLocator`, and disclosure builders from Task 1.
- Produces: `createTabTreeRegistry()`, message contracts `live-tree-initialize`, `live-tree-patch`, `live-tree-caret-context`, `live-tree-export`, and `live-tree-release`.

- [ ] **Step 1: Write failing registry tests**

Exercise two frames in one tab and another frame in a second tab:

```ts
registry.initialize({ tabId: 7, frameId: 0, capture: topCapture })
registry.attachFrame({ tabId: 7, frameId: 3, frameElementPath: [0, 2], capture: frameCapture })
registry.initialize({ tabId: 8, frameId: 0, capture: otherCapture })

expect(registry.size()).toBe(2)
expect(registry.get(7)?.state().treeId).not.toBe(registry.get(8)?.state().treeId)
expect(registry.get(7)?.frameIds()).toEqual([0, 3])
```

Assert repeated initialization for the same top document updates the existing tree, a new navigation key replaces it, patches are rejected for stale navigation keys, tab removal releases exactly one tree, and disclosure/export read the current version. Simulate MV3 service-worker restart and assert the registry restores the same tree ID/version from session storage before applying the next patch. Deliver two concurrent patch messages for one tab and assert their versions are serialized without a lost update.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- tab-tree-host.test.ts`

Expected: FAIL because the registry is missing.

- [ ] **Step 3: Implement the tab registry and typed messages**

Key registry entries by Chrome `sender.tab.id`, never by frame ID. Frame IDs label subtrees and patch sources only. A top-frame initialization supplies `{ navigationKey: location.href + performance.timeOrigin }`; a changed key calls `replaceDocument`, while a repeated key merges current capture data into the existing instance. Serialize operations through one promise queue per tab.

Persist each serializable `LiveTreeState`, navigation key, and frame attachment map under `chrome.storage.session` after committed updates. On a cold service-worker start, hydrate the requested tab entry before processing its message. Add the `storage` extension permission. Storage restoration preserves the same tree ID and does not create a concurrent second tree.

Route messages in `background.ts` using the real sender:

```ts
const tabId = sender.tab?.id
const frameId = sender.frameId ?? 0
if (tabId === undefined) return false
void treeMessages.handle({ tabId, frameId, message }).then(sendResponse)
return true
```

Register `chrome.tabs.onRemoved` cleanup. Do not store live DOM references in the service worker; the registry contains only serializable tree data.

- [ ] **Step 4: Run extension tests and typecheck**

Run:

```powershell
pnpm --filter @browser-distill/extension test -- tab-tree-host.test.ts message.test.ts
pnpm --filter @browser-distill/extension typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/live-tree apps/extension/src/background.ts apps/extension/package.json
git commit -m "feat(extension): host one live tree per tab"
```

---

### Task 3: DOM Capture, Mutation Patches, and Caret Mapping

**Files:**
- Create: `apps/extension/src/live-tree/dom-observer.ts`
- Create: `apps/extension/src/live-tree/dom-observer.test.ts`
- Create: `apps/extension/src/live-tree/client.ts`
- Create: `apps/extension/src/live-tree/client.test.ts`
- Modify: `apps/extension/src/document-capture.ts`
- Modify: `apps/extension/src/contents/editor-suggestions.ts`
- Modify: `apps/extension/src/completion/editor.ts`
- Modify: `apps/extension/src/completion/native-adapters.ts`

**Interfaces:**
- Consumes: background messages from Task 2 and existing editor adapters.
- Produces: `createLiveTreeClient({ document, runtime, frameId })`, `flush()`, `locateCaret(adapter)`, `getCaretDisclosure(signal)`, and adapter method `locateCaretNode(): { domPath: number[]; offset: number } | undefined`.

- [ ] **Step 1: Write failing DOM observer tests**

Use DOM-like fixtures to verify that character-data, child-list, attribute, editor input, open Shadow DOM, captured closed-root, same-origin frame, and inaccessible frame changes become normalized patches. Assert one mutation batch produces one background patch message and that form values/event attributes remain excluded.

- [ ] **Step 2: Write failing caret and lifecycle tests**

Assert native inputs, textareas, contenteditable text nodes, and nested editor blocks resolve a Unicode code-point offset and stable DOM path. Assert `start()` initializes once, `flush()` drains queued records before context retrieval, and `destroy()` disconnects observers and releases the frame without replacing the tab tree.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- dom-observer.test.ts client.test.ts native-adapters.test.ts`

Expected: FAIL because live-tree client and caret mapping are absent.

- [ ] **Step 4: Extract shared capture normalization**

Move the existing recursive DOM-to-`CaptureNode` normalization behind a reusable pure function. Keep current hidden-node, script/style, form-value, event-attribute, Shadow DOM, and frame protections. `captureCurrentDocument()` and the live-tree initial scan must call the same normalizer.

- [ ] **Step 5: Implement incremental observation and client RPC**

Observe the document root and reachable Shadow roots. Convert mutation records into the narrowest valid patch; when a mutation cannot be mapped safely, recapture and send a subtree replacement patch instead of replacing the tab tree. Debounce ordinary mutations, but make `flush()` synchronously take records and await background acknowledgement before requesting disclosure.

Only the top frame sends the top capture. Child frames attach under their explicit frame boundary. Content scripts in every frame share the tab-owned tree through background RPC.

- [ ] **Step 6: Wire the content script**

Create one `LiveTreeClient` before the completion controller, pass it as a controller dependency, and destroy it on `pagehide`. Keep the completion controller in frames so editors inside frames remain supported; never instantiate `LiveDocumentTree` in a content script.

- [ ] **Step 7: Run extension verification**

Run:

```powershell
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add apps/extension/src/live-tree apps/extension/src/document-capture.ts apps/extension/src/contents/editor-suggestions.ts apps/extension/src/completion
git commit -m "feat(extension): stream DOM and caret patches into the tab tree"
```

---

### Task 4: Prepared Context and Preparation-Status Contracts

**Files:**
- Modify: `packages/shared/src/completion-stream.ts`
- Modify: `packages/shared/src/completion-stream.test.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`

**Interfaces:**
- Consumes: `CaretDisclosure` serialized by the extension.
- Produces: `completionDocumentContextSchema`, `SemanticContextSignature`, `preparedKnowledgeSkillSchema`, `PreparedCompletionContext`, preparation status events, `buildCompletionTermPrompt(context)`, and `buildPreparedCompletionPrompt(context, committedText, candidate)`.

- [ ] **Step 1: Write failing schema tests**

Replace the flat `pageContext` request with a structural payload containing tree ID/version, active node, initial depth-three disclosure, caret disclosure, semantic signature, and recent edits. Define the signature explicitly:

```ts
type SemanticContextSignature = {
  regionKey: string
  digest: string
  tokens: string[]
}
```

`regionKey` is derived only from active-node and ancestor-heading IDs. `tokens` is a bounded unique normalized token set from active and caret-neighborhood text. `digest` identifies the exact token set for logging and exact hits. Add protocol events:

```ts
{ type: "preparation-status", stage: "document-structure" }
{ type: "preparation-status", stage: "knowledge-match" }
{ type: "preparation-status", stage: "completion-generation" }
{ type: "preparation-error", stage: "knowledge-match", message: "...", retryable: true }
```

Assert DOM metadata round-trips, unknown fields are rejected where appropriate, full Skill file maps have no per-file truncation schema, and old flat page context is rejected.

- [ ] **Step 2: Write failing prompt tests**

Assert the term prompt receives structural context but no Skill corpus, requests strict `{ "terms": [...] }`, and treats DOM text as untrusted. Assert the prepared completion prompt includes selected complete Skill files and structural context, contains no optional-tool language, and distinguishes `seed`, `branch-1`, and `branch-2`.

- [ ] **Step 3: Run shared tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- completion-stream.test.ts prompt.test.ts`

Expected: FAIL on missing schemas, events, and prompt builders.

- [ ] **Step 4: Implement contracts and prompt builders**

Keep client-to-server structural disclosure bounded, but do not send Knowledge Skill bodies from the extension. Define `PreparedCompletionContext` as a server-internal exported type whose `knowledgeSkills` entries contain all files from selected versions. Remove `buildFastSeedPrompt` optional-tool/fallback assumptions from the stream path and use the new prepared builder.

- [ ] **Step 5: Run shared verification**

Run:

```powershell
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/shared typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add packages/shared/src
git commit -m "feat(shared): define prepared completion context"
```

---

### Task 5: Model-Generated Terms, Deterministic Grep, and Context Cache

**Files:**
- Create: `apps/web/src/server/completion-context-service.ts`
- Create: `apps/web/src/server/completion-context-service.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`
- Modify: `apps/web/src/server/services.ts`

**Interfaces:**
- Consumes: structural completion context, `DistillDatabase.listDomainSkills()`, and model method `completionTerms(prompt, signal): Promise<string[]>`.
- Produces: `createCompletionContextService({ db, model, cacheSize })` with `prepare(input, signal): Promise<PreparedCompletionContext>`, `isCompatibleSemanticContext(previous, next)`, and deterministic `grepKnowledgeSkills(skills, terms, limit = 3)`.

- [ ] **Step 1: Write failing grep ranking tests**

Create at least five Skills and assert exact phrases outrank token-only matches, distinct-term coverage outranks repetition, metadata and `SKILL.md` receive the documented boost, ties resolve by Skill ID, only three Skills are returned, and every file from each current version is copied exactly.

```ts
expect(result.map(item => item.skillId)).toEqual(["skill-a", "skill-b", "skill-c"])
expect(result[0].files).toEqual({
  "SKILL.md": "# Exact source",
  "references/detail.md": "complete detail",
})
```

- [ ] **Step 2: Write failing preparation and cache tests**

Assert term generation occurs after structural input validation, zero grep hits prepares an empty list, term failure rejects without calling a completion stream, abort propagates, and compatible same-region semantic signatures reuse the cached term/Skill result. Use literal token sets to assert Jaccard similarity at or above `0.8` reuses, while changed region key, similarity below `0.8`, Skill version, or tree identity misses the cache.

- [ ] **Step 3: Run focused Web tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- completion-context-service.test.ts model.test.ts`

Expected: FAIL because completion preparation and `completionTerms` do not exist.

- [ ] **Step 4: Implement a tool-free term model call**

Use current AI SDK 7 local docs under `node_modules/ai/docs/` to verify `generateText` and structured output. Add `completionTerms` using `generateText` with the existing provider, no tools, disabled thinking through the existing fetch wrapper, strict parsing, deduplication, source-language preservation, and a small bounded term count. Do not reuse card-retrieval wording.

- [ ] **Step 5: Implement deterministic grep and bounded cache**

Normalize Unicode and case for matching without altering disclosed file contents. Score literal term occurrences, distinct matched terms, Skill name/summary/path, and root `SKILL.md` matches with named weights. Select three complete current versions. Cache only successful prepared knowledge results. Require equal tree ID and region key plus token-set Jaccard similarity of at least `0.8`; include selected version IDs in validation so updated Skills invalidate reuse.

- [ ] **Step 6: Run Web verification**

Run:

```powershell
pnpm --filter @browser-distill/web test -- completion-context-service.test.ts model.test.ts
pnpm --filter @browser-distill/web typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/src/server/completion-context-service.ts apps/web/src/server/completion-context-service.test.ts apps/web/src/server/model.ts apps/web/src/server/model.test.ts apps/web/src/server/services.ts
git commit -m "feat(completion): prepare structural knowledge context"
```

---

### Task 6: Tool-Free Seed and Concurrent Branch Model Streams

**Files:**
- Create: `apps/web/src/server/concurrent-streams.ts`
- Create: `apps/web/src/server/concurrent-streams.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Consumes: prepared prompt strings and abort signal.
- Produces: `streamCandidate(prompt, signal): AsyncIterable<string>` for all candidate types and `mergeAsyncStreams([{ id, stream }], signal)` yielding source-tagged chunks without serializing branches.

- [ ] **Step 1: Write failing direct-stream model tests**

Assert seed and branch generation both call AI SDK `streamText` with no `tools`, `toolChoice`, `ToolLoopAgent`, or JSONL instruction. Assert each receives its candidate-specific prepared prompt and the abort signal.

- [ ] **Step 2: Write failing concurrency tests**

Use deferred async generators. Block branch-1 after its first chunk, release branch-2, and assert branch-2 chunks arrive before branch-1 completes. Assert abort closes both iterators and one thrown branch is reported independently without stopping the surviving iterator.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- concurrent-streams.test.ts model.test.ts`

Expected: FAIL because direct branch streaming and the merger are absent.

- [ ] **Step 4: Implement one tool-free candidate primitive**

Replace `streamExpansion(input, toolbox, signal)` with:

```ts
streamCandidate(prompt: string, signal?: AbortSignal): AsyncIterable<string>
```

Both seed and branch callers use this primitive. Retain `maxOutputTokens`, `maxRetries: 0`, and the existing DeepSeek thinking-disable fetch behavior. Remove expansion tool types and tool registrations from completion generation; keep ToolLoopAgent only where unrelated non-completion features still require it.

- [ ] **Step 5: Implement fair concurrent iteration**

Race one pending `next()` per active iterator, immediately schedule the next read for the iterator that yielded, and emit `{ streamId, type: "chunk" | "error" | "done", value? }`. On abort, call `return()` for every iterator. Do not let a rejected iterator create an unhandled promise rejection.

- [ ] **Step 6: Run focused verification**

Run:

```powershell
pnpm --filter @browser-distill/web test -- concurrent-streams.test.ts model.test.ts
pnpm --filter @browser-distill/web typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/src/server/concurrent-streams.ts apps/web/src/server/concurrent-streams.test.ts apps/web/src/server/model.ts apps/web/src/server/model.test.ts
git commit -m "feat(completion): stream tool-free branches concurrently"
```

---

### Task 7: Strictly Gated Completion Stream Orchestration

**Files:**
- Modify: `apps/web/src/server/completion-stream-service.ts`
- Modify: `apps/web/src/server/completion-stream-service.test.ts`
- Modify: `apps/web/src/server/runtime.ts`
- Modify: `apps/web/src/server/runtime.test.ts`

**Interfaces:**
- Consumes: `completionContext.prepare`, `model.streamCandidate`, prompt builders, and concurrent merger.
- Produces: one NDJSON family with preparation statuses, seed events, and exactly two concurrent branch candidates.

- [ ] **Step 1: Write failing strict-gate tests**

Use deferred preparation. Open the stream, assert `document-structure` then `knowledge-match` statuses are emitted, and assert `streamCandidate` has zero calls until preparation resolves. Reject preparation and assert `preparation-error` is emitted with zero candidate starts/appends/terminals.

- [ ] **Step 2: Write failing concurrent branch protocol tests**

Assert fast terminal occurs before either branch starts. Then release branch-2 before branch-1 and verify previews interleave while candidate IDs and source order remain fixed. Assert each branch compares against the fast text, emits a Unicode-safe fork and deltas, and duplicate/pathological/change-prefix failures remain isolated. Assert a failed branch is never retried.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts runtime.test.ts`

Expected: FAIL because the service still starts seed immediately and uses tool-enabled expansion.

- [ ] **Step 4: Implement the preparation gate**

Validate request, emit `document-structure`, await context preparation, emit `knowledge-match` while terms/grep run through an optional progress callback, then emit `completion-generation`. Only after the immutable prepared context exists may `streamCandidate` be invoked. Scope every event to tree ID/version, anchor fingerprint, request family, and trie revision.

- [ ] **Step 5: Implement seed then two concurrent branches**

Normalize the seed with the existing Unicode-safe stream normalizer. After seed terminal, build branch-1 and branch-2 prompts and immediately create both streams. Use `mergeAsyncStreams`; maintain independent emitted text, sequence, terminal, and failure state for each candidate. Remove JSONL parsing and the PageContext/Skill toolbox from this service.

- [ ] **Step 6: Wire runtime dependencies**

Instantiate one completion context service from the runtime database/model and inject it into completion streams. Ensure runtime reset tests dispose caches and do not leak prepared contexts across database instances.

- [ ] **Step 7: Run Web verification**

Run:

```powershell
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add apps/web/src/server/completion-stream-service.ts apps/web/src/server/completion-stream-service.test.ts apps/web/src/server/runtime.ts apps/web/src/server/runtime.test.ts
git commit -m "feat(completion): gate generation on prepared context"
```

---

### Task 8: Controller Preparation State, Loading Copy, and Invalidation

**Files:**
- Modify: `apps/extension/src/completion/session.ts`
- Modify: `apps/extension/src/completion/session.test.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Modify: `apps/extension/src/completion/controller.test.ts`
- Modify: `apps/extension/src/completion/popup.ts`
- Modify: `apps/extension/src/completion/popup.test.ts`
- Modify: `apps/extension/src/completion/stream-port.ts`
- Modify: `apps/extension/src/completion/stream-port.test.ts`

**Interfaces:**
- Consumes: `LiveTreeClient.flush/getCaretDisclosure`, preparation status/error protocol, and current trie/session events.
- Produces: visible preparation phases, structural completion request payload, and cancellation keyed to tree/semantic invalidation.

- [ ] **Step 1: Write failing state and loading tests**

Assert the idle timer enters context preparation, not generation. Verify exact loading copy by stage:

```ts
expect(copyForStage("document-structure")).toBe("正在分析文档结构")
expect(copyForStage("knowledge-match")).toBe("正在匹配相关知识")
expect(copyForStage("completion-generation")).toBe("正在为你生成推荐输入")
```

Assert preparation errors close stale loading, retain no empty candidate row, and schedule the existing retry/backoff behavior.

- [ ] **Step 2: Write failing controller gate and invalidation tests**

Use deferred `liveTree.flush()` and `getCaretDisclosure()`. Assert no `stream` call before both resolve. Assert the outgoing request contains DOM structure and the explicit semantic signature. Assert a caret/tree invalidation aborts disclosure or the stream, stale disclosure cannot open a request, compatible same-region input keeps local trie pruning, and active-node/ancestor/root changes restart preparation.

- [ ] **Step 3: Run focused extension tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts popup.test.ts stream-port.test.ts`

Expected: FAIL because the controller currently constructs flat PageContext synchronously and has one loading state.

- [ ] **Step 4: Implement staged preparation UI**

Extend `showLoading(caret, text)` rather than creating multiple popup components. Session effects identify the stage. Preserve focus, anchor placement, composition handling, terminal selection, numeric shortcuts, and arrow semantics.

- [ ] **Step 5: Build request context from the tab tree**

On `request-prediction`, create an AbortController, await `liveTree.flush()`, locate the current caret, await the background disclosure, recheck adapter fingerprint and tree/anchor identity, then call `deps.stream`. Delete the flat `adapter.readPageStructure()` request construction and retire `PageContextIndexer` from the completion path.

Treat preparation status envelopes as popup updates, not trie events. Treat `preparation-error` as a failed request. Continue applying candidate events through the existing streaming trie assembler.

- [ ] **Step 6: Run extension verification**

Run:

```powershell
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add apps/extension/src/completion
git commit -m "feat(completion): prepare tree context before streaming"
```

---

### Task 9: Reuse the Tab Tree for Page Distillation

**Files:**
- Modify: `apps/extension/src/document-capture.ts`
- Modify: `apps/extension/src/document-capture.test.ts`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/src/live-tree/messages.ts`
- Modify: `apps/extension/src/live-tree/tab-tree-host.ts`
- Modify: `apps/extension/src/live-tree/tab-tree-host.test.ts`

**Interfaces:**
- Consumes: current tab-tree export message.
- Produces: `captureCurrentDocument()` backed by the live tree when available, with one explicit unsupported-page fallback capture.

- [ ] **Step 1: Write failing distillation reuse tests**

Assert popup capture requests `live-tree-export` for the active tab and converts that exact current tree version to `CaptureDocument`/snapshot input without running a second script capture. Assert full current text and DOM structure reflect applied completion/editor patches. Assert a tab without a content-script tree uses the existing scripting fallback once.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- document-capture.test.ts tab-tree-host.test.ts`

Expected: FAIL because distillation still captures independently.

- [ ] **Step 3: Implement live-tree export and conversion**

Export one immutable versioned tree state from the registry. Convert it to the existing capture/snapshot contract using the same node normalization; do not assign new semantic node identities during conversion. Keep the direct scripting capture only for pages where the live content script is unavailable and log that fallback explicitly.

- [ ] **Step 4: Run extension and document-reader verification**

Run:

```powershell
pnpm --filter @browser-distill/document-reader test
pnpm --filter @browser-distill/document-reader typecheck
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/document-capture.ts apps/extension/src/document-capture.test.ts apps/extension/popup.tsx apps/extension/src/live-tree
git commit -m "feat(distill): reuse the tab live document tree"
```

---

### Task 10: Diagnostics, Playground Coverage, and End-to-End Verification

**Files:**
- Modify: `apps/extension/src/completion/debug.ts`
- Modify: `apps/extension/src/completion/debug.test.ts`
- Modify: `apps/completion-dev/src/App.tsx`
- Modify: `apps/completion-dev/src/scenarios.ts`
- Modify: `docs/testing/document-editing-suggestions.md`

**Interfaces:**
- Consumes: live-tree, preparation, grep, and candidate lifecycle events.
- Produces: redacted diagnostic records and reproducible playground scenarios for tree/knowledge gating.

- [ ] **Step 1: Write failing diagnostics tests**

Assert logs include tree ID/version, patch counts, active node, disclosed node count, structural latency, terms, matched Skill IDs/versions/scores/character counts, knowledge latency, per-stream first preview/terminal latency, and cancellation reason. Assert form values, password text, authorization data, and full Skill contents are absent.

- [ ] **Step 2: Add playground fault and timing scenarios**

Add scenarios for delayed tree flush, delayed term generation, zero knowledge matches, three full Skill matches, stale caret during preparation, one failed branch, and cross-frame editor context. The playground must display preparation stages and preserve extension-origin logs unchanged.

- [ ] **Step 3: Run focused tests and verify RED**

Run:

```powershell
pnpm --filter @browser-distill/extension test -- debug.test.ts controller.test.ts
pnpm --filter @browser-distill/completion-dev test
```

Expected: FAIL until the new diagnostics and scenarios exist.

- [ ] **Step 4: Implement redacted logging and update the manual checklist**

Use IDs, counts, hashes, lengths, stage names, and durations only. Document extension reload, initial depth-three scan, mutation patching, cross-frame ownership, strict preparation gating, full selected Skill disclosure, concurrent branches, and cancellation verification for generic contenteditable, textarea, Feishu, Yuque, and DingTalk mocks.

- [ ] **Step 5: Run complete automated verification**

Run:

```powershell
pnpm --filter @browser-distill/document-reader test
pnpm --filter @browser-distill/document-reader typecheck
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/shared typecheck
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
pnpm --filter @browser-distill/completion-dev test
pnpm --filter @browser-distill/completion-dev typecheck
pnpm --filter @browser-distill/extension build
```

Expected: every command exits 0.

- [ ] **Step 6: Verify runtime behavior**

Restart the Web development server so the runtime singleton uses the new context service. Confirm Plasmo rebuilds `chrome-mv3-dev`, reload the unpacked extension, refresh the playground, and verify logs show:

```text
document-structure -> knowledge-match -> completion-generation
seed terminal -> branch-1 and branch-2 concurrent previews
```

Confirm no completion-model request precedes prepared-context completion and no completion request contains registered tools.

- [ ] **Step 7: Commit**

```powershell
git add apps/extension/src/completion/debug.ts apps/extension/src/completion/debug.test.ts apps/completion-dev docs/testing/document-editing-suggestions.md
git commit -m "test(completion): cover live context preparation"
```
