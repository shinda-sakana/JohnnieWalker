# Full Completion Candidate List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Display and insert complete trie-backed recommendations instead of revealing one compressed branch segment at a time.

**Architecture:** The trie remains the only candidate source of truth. A new terminal-path projection supplies complete candidates to the session and popup; selection resolves a terminal path, inserts its full remaining text, prunes to its terminal node, and reuses the existing immediate expansion request.

**Tech Stack:** TypeScript, Vitest, Plasmo browser extension, pnpm.

## Global Constraints

- Display every complete recommendation reachable from the current trie node, without an artificial limit.
- Sort by remaining Unicode code-point length descending, then original model rank, then text for determinism.
- Keep numeric shortcuts for rows 1-3 and arrow-key navigation for every row.
- Preserve trie matching, merging, mismatch delay, IME behavior, loading, backoff, and editor adapters.

---

### Task 1: Complete trie paths

**Files:**
- Modify: `apps/extension/src/completion/trie.ts`
- Test: `apps/extension/src/completion/trie.test.ts`

**Interfaces:**
- Produces: `CompleteCandidate { id: string; text: string; endpoint: TrieNode; bestRank: number }`
- Produces: `listCompleteCandidates(root: TrieNode): CompleteCandidate[]`
- Produces: `selectCandidate(root: TrieNode, candidateId: string): { insertedText: string; root: TrieNode }`

- [ ] **Step 1: Write failing enumeration and ordering tests**

Add tests that build `['短建议', '这是最长建议', '同长甲乙', '同长丙丁']`, assert all terminal strings are returned, assert longest-first order, and assert equal-length candidates retain model rank. Add a consumed-subtree assertion using `consumeText` so returned text contains only the unconsumed suffix.

- [ ] **Step 2: Run the trie test and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/trie.test.ts`

Expected: FAIL because `listCompleteCandidates` and `selectCandidate` are not exported.

- [ ] **Step 3: Implement terminal-path enumeration and selection**

Walk children recursively with Unicode characters, emit at each terminal, preserve the terminal node as `endpoint`, and sort by `Array.from(text).length`, `bestRank`, then `localeCompare`. Resolve selection from the enumerated list and return the full suffix plus terminal node.

- [ ] **Step 4: Run trie tests and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/trie.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/completion/trie.ts apps/extension/src/completion/trie.test.ts
git commit -m "feat(completion): enumerate complete trie candidates"
```

### Task 2: Session selection and lifecycle

**Files:**
- Modify: `apps/extension/src/completion/session.ts`
- Test: `apps/extension/src/completion/session.test.ts`

**Interfaces:**
- Consumes: `listCompleteCandidates` and `selectCandidate` from Task 1.
- Changes: `render-popup` carries `candidates: CompleteCandidate[]`.
- Keeps: selection identifiers in existing `highlightedEdgeId`, `edgeId`, and pointer event fields to avoid controller protocol churn.

- [ ] **Step 1: Write failing session tests**

Change the branch-selection tests to assert that initial rendering contains all full recommendations, digit selection inserts the entire first recommendation, arrows reach later full recommendations, and successful insertion retains the selected terminal root and emits an immediate `request-prediction`. Extend the matching-input test to assert the popup rows contain only full remaining suffixes after consumption.

- [ ] **Step 2: Run session tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/session.test.ts`

Expected: FAIL because effects still expose compressed edges and selection inserts only a compressed segment.

- [ ] **Step 3: Switch session projection to complete candidates**

Replace `listCompressedEdges`/`selectEdge` usages in rendering, digit selection, highlight movement, and confirmation with complete-candidate equivalents. Keep `needsExpansion` unchanged for manual-input request timing. On insertion success, retain the terminal root and existing immediate request effect.

- [ ] **Step 4: Run session and controller tests and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/session.test.ts src/completion/controller.test.ts`

Expected: PASS after updating controller test expectations only where render payload names changed.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/completion/session.ts apps/extension/src/completion/session.test.ts apps/extension/src/completion/controller.test.ts
git commit -m "feat(completion): select full recommendations"
```

### Task 3: Popup full-list rendering

**Files:**
- Modify: `apps/extension/src/completion/popup.ts`
- Modify if required by type propagation: `apps/extension/src/completion/controller.ts`
- Test: `apps/extension/src/completion/popup.test.ts`
- Test if modified: `apps/extension/src/completion/controller.test.ts`

**Interfaces:**
- Consumes: `CompleteCandidate[]` from Task 1 through the session render effect.
- Preserves: `CompletionPopup.show(items, highlightedId, caret)` behavior, pointer callbacks, ARIA list metadata, first-three shortcuts, and scrolling.

- [ ] **Step 1: Write failing popup test**

Build four `CompleteCandidate` fixtures with full 50-100 character texts. Assert `toPopupRows` preserves every full text, exposes four rows, assigns shortcuts `['1', '2', '3', undefined]`, and marks the requested terminal candidate active.

- [ ] **Step 2: Run popup tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/popup.test.ts`

Expected: FAIL because the popup accepts `CompressedEdge[]`.

- [ ] **Step 3: Change popup types and controller wiring**

Make popup projection and `CompletionPopup.show` accept complete candidates. Rename local variables from edges to candidates where it improves clarity, without changing layout, keyboard handling, pointer restoration, loading UI, or popup placement.

- [ ] **Step 4: Run focused extension tests and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/popup.test.ts src/completion/controller.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/extension/src/completion/popup.ts apps/extension/src/completion/popup.test.ts apps/extension/src/completion/controller.ts apps/extension/src/completion/controller.test.ts
git commit -m "feat(completion): render full recommendation list"
```

### Task 4: Regression verification

**Files:**
- Modify only tests that reveal an intended full-candidate expectation missed above.

**Interfaces:**
- Verifies the complete extension feature across trie, state machine, popup, controller, adapters, and build output.

- [ ] **Step 1: Run the complete extension suite**

Run: `pnpm --filter @browser-distill/extension test`

Expected: all tests PASS.

- [ ] **Step 2: Run static and production verification**

Run: `pnpm --filter @browser-distill/extension typecheck`

Run: `pnpm --filter @browser-distill/extension build`

Expected: both commands exit 0.

- [ ] **Step 3: Inspect the final diff**

Run: `git diff --check` and `git status --short`.

Expected: no whitespace errors; unrelated user changes remain unstaged and unmodified.

- [ ] **Step 4: Commit any final test-only alignment**

If Task 4 required intended expectation changes, commit only those exact test files with:

```powershell
git commit -m "test(completion): cover full candidate workflow"
```

If no files changed, do not create an empty commit.
