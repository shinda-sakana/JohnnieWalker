# Document Completion Loading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a caret-positioned `正在为你生成推荐输入` loading popup during an initial completion request when no trie exists.

**Architecture:** The session reducer emits a dedicated loading effect, the popup owns rendering and placement, and the controller supplies the current caret rectangle. Existing trie-expansion requests retain their candidate view.

**Tech Stack:** TypeScript, Vitest, Shadow DOM, Plasmo MV3.

## Global Constraints

- Loading is visible only while requesting with no trie.
- Loading closes or is replaced on every terminal or invalidating transition.
- Loading never takes focus or intercepts IME/editor input.
- Reduced motion disables spinner rotation.

---

### Task 1: Add the loading state across reducer, popup, and controller

**Files:**
- Modify: `apps/extension/src/completion/session.ts`
- Test: `apps/extension/src/completion/session.test.ts`
- Modify: `apps/extension/src/completion/popup.ts`
- Test: `apps/extension/src/completion/popup.test.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Test: `apps/extension/src/completion/controller.test.ts`

**Interfaces:**
- Produces: `CompletionEffect` variant `{ type: "render-loading" }`.
- Produces: `CompletionPopup.showLoading(caret): void`.

- [x] **Step 1: Write failing reducer and controller tests**

Assert that the initial `prediction-timer-elapsed` emits `render-loading` before
`request-prediction`, while an insertion-driven expansion with an existing trie emits no loading.
Assert that the controller calls `popup.showLoading(caret)` as soon as the request begins.

- [x] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/session.test.ts src/completion/controller.test.ts`

Expected: FAIL because `render-loading` and `showLoading` do not exist.

- [x] **Step 3: Implement the reducer effect and controller execution**

Add `render-loading` only when `state.trie` is absent. In the controller, resolve
`adapter.getCaretRect()` and call `popup.showLoading`; close when no caret is available.

- [x] **Step 4: Write and implement popup loading tests and view**

Add a pure `loadingPopupText` constant test, extend `CompletionPopup`, and render a status element
with spinner plus `role="status"` and `aria-live="polite"`. Reuse `layoutPopup`; disable animation
under `prefers-reduced-motion`.

- [x] **Step 5: Run focused verification**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/session.test.ts src/completion/controller.test.ts src/completion/popup.test.ts`

Expected: PASS.

- [x] **Step 6: Run full verification and commit**

Run: `pnpm test && pnpm typecheck && pnpm build`

Expected: PASS, and the production extension manifest retains its content script and service worker.

Commit: `feat: show loading while generating completions`.
