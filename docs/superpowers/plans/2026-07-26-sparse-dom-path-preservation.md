# Sparse DOM Path Preservation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve real capturable-DOM child indexes in the live tree so a lazily disclosed caret path such as `[2, 669, 4]` remains locatable.

**Architecture:** Add an optional `domChildIndex` to live-tree nodes and make path recomputation use it instead of compact `childIds` positions. Initial capture and insertion/move patches populate the index; children remain stored in deterministic DOM-index order. Extension integration tests prove lazy expansion can resolve a sparse caret branch.

**Tech Stack:** TypeScript, Zod-backed shared contracts, Vitest, pnpm workspaces.

## Global Constraints

- Preserve one live tree per tab and update that tree in place.
- Do not eagerly materialize undisclosed siblings.
- Do not change popup, retry, knowledge matching, or generation behavior.
- Use test-first development and preserve compatibility with existing compact indexes.

---

### Task 1: Preserve Sparse Child Indexes in the Live Tree

**Files:**
- Modify: `packages/document-reader/src/contracts.ts:154-181`
- Modify: `packages/document-reader/src/live-tree/live-tree.ts:24-130`
- Test: `packages/document-reader/src/live-tree/live-tree.test.ts`

**Interfaces:**
- Consumes: existing `LiveTreePatch` values whose `index` is the real capturable-DOM child index.
- Produces: `LiveTreeNode.domChildIndex?: number`; `findByDomPath(path)` resolves sparse paths after insert and move operations.

- [ ] **Step 1: Write the failing sparse-insert test**

Add a test which creates a shallow body, inserts one paragraph with `index: 669`, and asserts both `tree.findByDomPath([669])` and `tree.node(id)?.domChildIndex === 669`.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `pnpm --filter @browser-distill/document-reader test -- src/live-tree/live-tree.test.ts`

Expected: FAIL because the inserted node is currently recomputed at `[0]` and has no `domChildIndex`.

- [ ] **Step 3: Add the node index contract and minimal tree implementation**

Add `domChildIndex?: number` to `LiveTreeNode`. During full capture, assign the capture child index. During insertion and moves, assign `patch.index`, replace any disclosed sibling using the same index, and order `childIds` by `domChildIndex`. Change `recompute` to append `child.domChildIndex ?? compactIndex`.

- [ ] **Step 4: Add nested, replacement, and move coverage**

Assert nested sparse inserts preserve all path segments, inserting twice at one DOM index replaces the old disclosure, and moving a node updates its sparse path without changing tree identity.

- [ ] **Step 5: Run document-reader tests and typecheck**

Run:

```powershell
pnpm --filter @browser-distill/document-reader test
pnpm --filter @browser-distill/document-reader typecheck
```

Expected: all tests and type checking pass.

- [ ] **Step 6: Commit**

```powershell
git add packages/document-reader/src/contracts.ts packages/document-reader/src/live-tree/live-tree.ts packages/document-reader/src/live-tree/live-tree.test.ts
git commit -m "fix: preserve sparse DOM paths in live tree"
```

### Task 2: Verify Sparse Caret Expansion Across the Extension Boundary

**Files:**
- Modify: `apps/extension/src/live-tree/client.test.ts`
- Modify: `apps/extension/src/live-tree/dom-observer.ts`
- Test: `apps/extension/src/live-tree/dom-observer.test.ts`

**Interfaces:**
- Consumes: `insertNode.index` as a capturable-child index and server-returned live-tree nodes with `domChildIndex`.
- Produces: `locateCaret(adapter)` returns a locator after expansion of sparse path `[669]`; mutation insertion indexes use the same filtered child domain as `domPathForNode`.

- [ ] **Step 1: Write the failing sparse-caret client test**

Extend the client test so `expandPath([669])` returns an insert patch at index 669 and the returned state contains a leaf at `domPath: [669]`; assert `locateCaret` returns that leaf.

- [ ] **Step 2: Write the failing observer-index test**

Create a child-list record containing an excluded or whitespace sibling before an added capturable node. Assert the patch index equals its position among capturable children, matching `domPathForNode`.

- [ ] **Step 3: Run focused extension tests and verify RED**

Run:

```powershell
pnpm --filter @browser-distill/extension test -- src/live-tree/client.test.ts src/live-tree/dom-observer.test.ts
```

Expected: the observer test fails because it currently indexes raw `childNodes`; the client fixture cannot represent the sparse index without the Task 1 contract.

- [ ] **Step 4: Align observer indexing with captured DOM paths**

Export or reuse one capturability predicate from `document-capture.ts`, filter `record.target.childNodes` through it, and calculate insertion indexes in that filtered list.

- [ ] **Step 5: Run extension tests and typecheck**

Run:

```powershell
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
```

Expected: all tests and type checking pass.

- [ ] **Step 6: Commit**

```powershell
git add apps/extension/src/live-tree/client.test.ts apps/extension/src/live-tree/dom-observer.ts apps/extension/src/live-tree/dom-observer.test.ts apps/extension/src/document-capture.ts
git commit -m "fix: align live mutations with capturable DOM paths"
```

### Task 3: Regression Verification

**Files:**
- Verify only; no production files expected.

**Interfaces:**
- Consumes: completed sparse-path implementation.
- Produces: evidence that all workspace behavior remains valid and the extension bundle builds.

- [ ] **Step 1: Run all workspace tests**

Run: `pnpm test`

Expected: every workspace test passes.

- [ ] **Step 2: Run all workspace typechecks**

Run: `pnpm typecheck`

Expected: every workspace typecheck passes.

- [ ] **Step 3: Build the extension**

Run: `pnpm --filter @browser-distill/extension build`

Expected: Plasmo produces the extension bundle successfully.

- [ ] **Step 4: Check patch hygiene**

Run:

```powershell
git diff --check
git status --short
```

Expected: no whitespace errors; unrelated pre-existing user files remain untouched.
