# Task 3 Report: Map Expansion Previews Into Trie Events

## Status

Complete. The completion service now consumes `model.streamExpansion()` through `parseExpansionJsonl()` and exposes partial branches through the existing scoped trie event protocol before provider completion. The extension renders previews as muted and disabled, promotes non-empty terminal branches to selectable rows, and aligns the first three numeric shortcuts with the first three selectable rows.

## Commit

- `feat(completion): reveal streamed branches progressively` (this task's commit)

## Files

- `apps/web/src/server/completion-stream-service.ts`
- `apps/web/src/server/completion-stream-service.test.ts`
- `apps/extension/src/completion/streaming-trie.ts`
- `apps/extension/src/completion/streaming-trie.test.ts`
- `apps/extension/src/completion/popup.ts`
- `apps/extension/src/completion/popup.test.ts`
- `apps/extension/src/completion/session.ts`
- `apps/extension/src/completion/session.test.ts`
- `apps/extension/src/completion/controller.ts`
- `apps/extension/src/completion/controller.test.ts`
- `.superpowers/sdd/incremental-branch-streaming/task-3-report.md`

## RED Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts`
  - Failed 5 of 8 tests because the service still awaited the removed batch `expand()` boundary and emitted no streamed branch events.
  - The controllable provider test specifically observed only the terminal seed while the first partial expansion branch was available.
- `pnpm --filter @browser-distill/extension test -- streaming-trie.test.ts popup.test.ts session.test.ts`
  - Failed 2 of 22 tests: generating rows had no muted view-model state, and digit `1` targeted the raw first row instead of the first selectable row.
- The branch-index mutation run failed because `branch-10` was emitted; restoring the nine-candidate guard made the new boundary test pass.
- `pnpm --filter @browser-distill/extension test -- controller.test.ts`
  - Failed because `phase-complete` produced a fourth popup render after the third render had already made the terminal candidate visible.

## GREEN Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts`
  - 9 of 9 tests passed.
- `pnpm --filter @browser-distill/extension test -- streaming-trie.test.ts popup.test.ts session.test.ts controller.test.ts`
  - 33 of 33 tests passed.
- The timing test proves a Unicode-aware `fork` plus initial `append` arrives while the provider is still blocked, the terminal and final delta arrive before the provider releases a later candidate, and phase completion waits for provider end.
- Candidate-local tests cover malformed, empty, oversized, seed-duplicate, prior-terminal-duplicate, cancellation, scoped expansion failure, short terminal candidates, and the `branch-1` through `branch-9` limit.

## Full Verification

- `pnpm --filter @browser-distill/web test` — 30 files, 176 tests passed.
- `pnpm --filter @browser-distill/web typecheck` — passed with exit code 0.
- `pnpm --filter @browser-distill/extension test` — 21 files, 96 tests passed.
- `pnpm --filter @browser-distill/extension typecheck` — passed with exit code 0.
- `git diff --check` — passed.

## Self-Review

- Confirmed there are no remaining `model.expand` uses or types in the completion stream service or its tests.
- Stable branch IDs derive from parser indexes and are capped at `branch-9`.
- Fork offsets use Unicode code points. Each branch has contiguous independent sequence numbers, and only newly received suffix text is appended.
- Terminal candidates are emitted immediately, counted only after a valid terminal, and deduplicated against the seed and earlier terminal branches without touching prior branches.
- Parser errors, duplicates, and the defensive 100-code-point maximum fail only their candidate. Short non-empty terminal candidates remain valid.
- Cancellation emits no later candidate or phase event; already emitted terminal events are not retracted.
- Expansion errors stay scoped to `branch-expand` and do not remove the terminal seed.
- Preview rows are generating, muted, unselectable, and unnumbered. Terminal rows become selectable and numeric shortcuts/keypresses both use selectable-row order.
- Non-mutating phase-complete events no longer cause duplicate popup renders.

## Concerns

None.

## Fix Round 1

### Status

Complete. Cancellation is now checked at every completion-service envelope boundary, including seed phase completion and each fork/append/terminal boundary within one parser event. Streamed arrow navigation rotates through selectable candidates only and continues rendering the full streamed list, so generating previews stay visible and muted.

### RED Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts`
  - 3 of 12 tests failed before the fix.
  - Abort immediately after `fork` leaked both `append` and `terminal`.
  - Abort immediately after `append` leaked `terminal`.
  - Abort immediately after the seed `terminal` leaked fast-seed `phase-complete`.
- `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts`
  - The reducer test failed because arrow movement returned a path-derived ordinary-trie ID instead of the next streamed terminal ID.
  - The controller test failed because the popup collapsed from two streamed rows to one ordinary-trie row, removing the generating preview.

### GREEN Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts` — 12 of 12 tests passed.
- `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts` — 25 of 25 tests passed.
- Deterministic async-generator tests now abort after the yielded fork, append, and seed terminal boundaries and observe no later envelope.
- Reducer and controller tests confirm arrows select only terminal rows while `toPopupRows()` still reports the preview as `generating: true`, `selectable: false`, and `muted: true`.

### Full Verification

- `pnpm --filter @browser-distill/web test` — 30 files, 179 tests passed.
- `pnpm --filter @browser-distill/web typecheck` — passed with exit code 0.
- `pnpm --filter @browser-distill/extension test` — 21 files, 98 tests passed.
- `pnpm --filter @browser-distill/extension typecheck` — passed with exit code 0.
- `git diff --check` — passed.

### Self-Review

- Confirmed every `yield` in `completion-stream-service.ts` is preceded by an abort guard or an equivalent non-aborted condition.
- Confirmed cancellation after the seed phase boundary does not start expansion work.
- Confirmed `renderStream()` never preserves an unselectable highlight when a selectable streamed row exists.
- Confirmed streamed arrow movement filters the navigation set but passes the unfiltered streamed candidates back to `renderStream()`.

### Concerns

None.
