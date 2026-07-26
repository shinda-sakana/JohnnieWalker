# React-Stable Caret Anchor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep completion context preparation working when React invalidates queued tree patches or remounts the exact caret leaf.

**Architecture:** The live-tree client recaptures the current DOM into the same tree when a patch batch fails specifically because a referenced node disappeared. Caret lookup prefers an exact path, then returns the deepest disclosed path prefix as a structural anchor; the controller overlays the adapter's current caret text before transport.

**Tech Stack:** TypeScript, Vitest, Plasmo extension, pnpm workspaces.

## Global Constraints

- Preserve one tree identity per tab during recovery.
- Exact caret-node lookup remains preferred over ancestor fallback.
- Completion must not start until tree disclosure and current adapter text are both available.
- Fingerprint changes continue to invalidate requests.
- Do not change retry timing, popup behavior, knowledge matching, or generation.

---

### Task 1: Recover Missing-Node Mutation Batches

**Files:**
- Modify: `apps/extension/src/live-tree/client.ts`
- Test: `apps/extension/src/live-tree/client.test.ts`

**Interfaces:**
- Consumes: failed `live-tree-patch` responses whose error matches `Live tree node not found:`.
- Produces: `flush()` returns a refreshed same-tree state and emits `tree-flush-recovered`.

- [ ] Write a failing test where observer flush returns an update for a removed node, patch transport rejects with `Live tree node not found`, and replace transport returns the same tree ID at a newer version.
- [ ] Run `pnpm --filter @browser-distill/extension test -- src/live-tree/client.test.ts` and confirm the missing-node error currently escapes.
- [ ] Extract one internal recapture operation that captures, sends `live-tree-replace`, recreates the observer, and preserves tree identity.
- [ ] Catch only missing-node patch failures in `flush()`, invoke recapture once, and emit recovery metadata. Assert unrelated errors still reject.
- [ ] Run the focused client tests and commit with `fix: recover stale React tree patches`.

### Task 2: Resolve Stable Structural Caret Anchors

**Files:**
- Modify: `apps/extension/src/live-tree/client.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Test: `apps/extension/src/live-tree/client.test.ts`
- Test: `apps/extension/src/completion/controller.test.ts`

**Interfaces:**
- Produces: caret locator enriched with `mappingMode: "exact" | "ancestor"`, `targetDepth`, and `matchedDepth` for extension-local use.
- Consumes: `adapter.readContext()` as the authoritative `before` and `after` text.

- [ ] Write a failing client test where target path `[2, 7, 4]` is absent after refresh but node `[2, 7]` exists; assert ancestor locator selection. Assert exact lookup wins when both exist.
- [ ] Implement deepest-prefix selection after exact expansion and recapture are exhausted, excluding the root-only match.
- [ ] Write a failing controller test asserting tree structure comes from disclosure while `caret.before` and `caret.after` come from the current adapter context.
- [ ] Overlay adapter caret text before `fromDisclosures`, log mapping mode/depth without text, and preserve both fingerprint checks.
- [ ] Run focused client/controller tests, extension tests, and extension typecheck. Commit with `fix: anchor caret context across React remounts`.

### Task 3: Full Verification

**Files:**
- Verify only.

- [ ] Run `pnpm test`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm --filter @browser-distill/extension build`.
- [ ] Run `git diff --check` and verify only pre-existing user files remain uncommitted.
