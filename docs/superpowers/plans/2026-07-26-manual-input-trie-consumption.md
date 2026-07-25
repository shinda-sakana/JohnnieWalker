# Manual Input Trie Consumption Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consume matching user input through the current completion trie without redundant requests, and repredict after one second for empty-tree, mismatching, destructive, or unverifiable input.

**Architecture:** A pure trie operation atomically consumes Unicode text. Editor adapters preserve input metadata, while the controller compares pre/post caret context to classify a trusted pure insertion. The session reducer promotes matched subtrees, requests immediate expansion only at branch/terminal/leaf nodes, and retains delayed invalidation for mismatches.

**Tech Stack:** TypeScript 5.8, Vitest 3, DOM InputEvent/CompositionEvent, Plasmo MV3.

## Global Constraints

- Process trie text by Unicode code point.
- Never retain a partial match when one character in the same input transaction mismatches.
- Request no model completion while a matched root is non-terminal with exactly one child.
- Immediately expand a matched branch, terminal, or leaf without replacing existing candidates with loading.
- Empty-tree, destructive, replacement, and unverifiable changes restart the 1,000 ms idle prediction cycle.
- Never incrementally consume active IME composition.

---

### Task 1: Add Atomic Unicode Trie Consumption

**Files:**
- Modify: `apps/extension/src/completion/trie.ts`
- Test: `apps/extension/src/completion/trie.test.ts`

**Interfaces:**
- Produces: `consumeText(root, text): { matched: true; root: TrieNode } | { matched: false }`.
- Produces: `needsExpansion(root): boolean` for terminal, branch, and leaf roots.

- [ ] **Step 1: Write failing trie tests**

Test matching single and multiple characters, emoji as one code point, mismatch after a valid prefix
remaining atomic, and expansion decisions for single-child, branch, terminal, and leaf nodes.

- [ ] **Step 2: Run tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/trie.test.ts`

Expected: FAIL because `consumeText` and `needsExpansion` are missing.

- [ ] **Step 3: Implement minimal immutable consumption**

Walk `Array.from(text)` without mutating `root`. Return only the final node after every character
matches. `needsExpansion` returns `root.terminal || root.children.size !== 1`.

- [ ] **Step 4: Run tests and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/trie.test.ts`

Expected: PASS.

---

### Task 2: Preserve and Verify Editor Input Deltas

**Files:**
- Modify: `apps/extension/src/completion/editor.ts`
- Modify: `apps/extension/src/completion/native-adapters.ts`
- Test: `apps/extension/src/completion/native-adapters.test.ts`
- Create: `apps/extension/src/completion/input-delta.ts`
- Create: `apps/extension/src/completion/input-delta.test.ts`

**Interfaces:**
- Changes: input `EditorChange` includes `inputType?: string`, `data?: string | null`, and `isComposing?: boolean`.
- Produces: `derivePureInsertion(previous, next, metadata): string | undefined`.

- [ ] **Step 1: Write failing metadata and delta tests**

Test native metadata propagation and pure insertion derivation for typing, paste-style context diff,
emoji, capped-context suffix verification, unchanged duplicate events, deletion, replacement,
changed after-context, and ambiguous diffs.

- [ ] **Step 2: Run tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/native-adapters.test.ts src/completion/input-delta.test.ts`

Expected: FAIL because metadata is discarded and the delta helper is missing.

- [ ] **Step 3: Implement event metadata propagation**

Forward fields from real `InputEvent` objects. Composition and blur event shapes remain unchanged.

- [ ] **Step 4: Implement conservative pure-insertion derivation**

Accept only `insert*` input types, unchanged `after` context, and a non-empty suffix proven by both
context comparison and event data when data is present. Return `undefined` for destructive,
replacement, unchanged, or ambiguous changes.

- [ ] **Step 5: Run tests and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/native-adapters.test.ts src/completion/input-delta.test.ts`

Expected: PASS.

---

### Task 3: Consume Matching Manual Input in the Session

**Files:**
- Modify: `apps/extension/src/completion/session.ts`
- Test: `apps/extension/src/completion/session.test.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Test: `apps/extension/src/completion/controller.test.ts`

**Interfaces:**
- Replaces: generic `external-input` with `external-input-matched { text, anchor }` and `external-input-mismatched { anchor? }`.
- Controller retains `lastContext` for the active binding and classifies each external transaction.

- [ ] **Step 1: Write failing reducer tests**

Test local subtree promotion with no request on a single-child root, immediate request at branch,
terminal, and leaf roots, atomic mismatch delayed by 1,000 ms, empty-tree mismatch, and revision/
committed-text updates.

- [ ] **Step 2: Run reducer tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/session.test.ts`

Expected: FAIL because the manual-input events are missing.

- [ ] **Step 3: Implement reducer transitions**

Matched input cancels stale work, promotes the consumed root, updates anchor/revision/committed text,
and renders remaining edges. Emit an immediate request only when `needsExpansion` is true. Mismatch
clears state and schedules the existing 1,000 ms prediction.

- [ ] **Step 4: Write failing controller and IME tests**

Test a verified matching input avoiding a request, branch-point input requesting immediately,
mismatch restarting the timer, empty tree, context snapshot refresh, composition inputs ignored,
composition-end finalized delta consumed once, and internal insertion unchanged.

- [ ] **Step 5: Implement controller snapshot classification**

Capture context when binding/anchor activates and after every handled change. Ignore unchanged
duplicate input events. During composition preserve the pre-composition snapshot; on composition end
derive and dispatch the finalized transaction once. Subsequent duplicate input with identical
context is ignored.

- [ ] **Step 6: Run focused verification**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/trie.test.ts src/completion/input-delta.test.ts src/completion/native-adapters.test.ts src/completion/session.test.ts src/completion/controller.test.ts`

Expected: PASS.

- [ ] **Step 7: Run full verification and commit**

Run: `pnpm test`, `pnpm typecheck`, and `pnpm build`.

Expected: all workspace tests, type checks, and production builds pass; the extension manifest still
contains its all-frame content script and service worker.

Commit: `feat: consume matching manual input through trie`.
