# Three Stable Completion Candidates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Display at most one seed and two streamed branches in stable model-output order.

**Architecture:** Keep the existing streaming protocol and trie. Constrain expansion at both the model instruction and server acceptance boundary, then change the assembler's presentation ordering from text length to immutable source rank so streaming growth cannot move rows or numeric shortcuts.

**Tech Stack:** TypeScript, AI SDK 7, Vitest, existing completion NDJSON protocol.

## Global Constraints

- Display at most three candidates: seed, branch-1, branch-2.
- Request exactly two additional branches from the model.
- Ignore extra model branches; do not retry merely to fill missing branches.
- Preserve model-output order regardless of text length or streaming growth.
- Incomplete rows remain visible, muted, unnumbered, and unselectable until terminal.

---

### Task 1: Fix Branch Count at Two

**Files:**
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`
- Modify: `apps/web/src/server/completion-stream-service.ts`
- Modify: `apps/web/src/server/completion-stream-service.test.ts`

**Interfaces:**
- Consumes: existing JSONL branch stream with parser candidate indexes.
- Produces: only `branch-1` and `branch-2` protocol candidates.

- [ ] **Step 1: Write failing count tests**

```ts
expect(agentSettings.current.instructions).toContain("exactly 2 additional branches")
expect(branchIds).toEqual(["branch-1", "branch-2"])
```

Feed three valid JSONL candidates and assert the third produces no fork, append, terminal, or candidate-error event. Also test one returned branch completes normally without retry.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- model.test.ts completion-stream-service.test.ts`

Expected: FAIL because the prompt requests 4-9 and the service currently accepts up to nine branches.

- [ ] **Step 3: Implement the minimal count change**

Change the expansion instruction to request exactly two additional branches. Define a named server constant for the two-branch limit and skip parser indexes at or above it before creating branch state or emitting events.

- [ ] **Step 4: Run focused tests and commit**

Run: `pnpm --filter @browser-distill/web test -- model.test.ts completion-stream-service.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

Commit: `feat(completion): limit expansion to two branches`

### Task 2: Preserve Stable Source Order

**Files:**
- Modify: `apps/extension/src/completion/streaming-trie.ts`
- Modify: `apps/extension/src/completion/streaming-trie.test.ts`
- Modify: `apps/extension/src/completion/session.test.ts`
- Modify: `apps/extension/src/completion/popup.test.ts`

**Interfaces:**
- Consumes: immutable `sourceRank` assigned at candidate creation.
- Produces: candidate lists ordered by ascending source rank.

- [ ] **Step 1: Write failing stable-order tests**

Create a long seed, short branch-1, and medium branch-2. Assert list order remains `["seed", "branch-1", "branch-2"]` before and after additional append events change their lengths. Assert popup shortcut positions remain `1`, `2`, `3` after terminal events and arrows follow the same selectable order.

- [ ] **Step 2: Run extension tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- streaming-trie.test.ts session.test.ts popup.test.ts`

Expected: FAIL because `StreamingTrieAssembler.list()` sorts by descending text length.

- [ ] **Step 3: Implement source-rank ordering**

Replace the length comparator with ascending `sourceRank`. Do not change candidate creation, generating/selectable semantics, digit filtering, or arrow filtering.

- [ ] **Step 4: Run full verification**

Run:

```powershell
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/shared typecheck
```

Expected: all commands exit 0.

- [ ] **Step 5: Commit and restart runtimes**

Commit: `feat(completion): preserve streamed candidate order`

Restart the Web development server because its runtime singleton caches the model/service. Confirm the Plasmo watcher rebuilds the content script, then refresh the playground tab.

