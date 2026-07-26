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

## Final Review Fix Wave

### Status

Complete. The final review issues are covered by focused regressions and the full web, extension, and shared verification suites.

### RED Evidence

- Length and prompt cycle:
  - The web service rejected a valid 101-code-point terminal candidate, the extension assembler kept it unselectable, and the model prompt did not explicitly request 4-9 additional branches.
  - A 1001-code-point candidate established the new shared pathological rejection boundary.
- Provider interruption cycle:
  - A provider exception after one terminal branch and one preview emitted `request-error` without first emitting `candidate-error` for the incomplete branch.
- Trie ordering and offset cycle:
  - Four tests failed before the fix: Unicode late-fork rebasing after parent pruning, reorder-limit candidate isolation, equivalent buffered duplicate preservation, and conflicting buffered duplicate isolation.
- Transport failure cycle:
  - A rejected stream closed the popup even when terminal candidates remained usable, while incomplete-only state remained retained.
  - With assembler cleanup temporarily absent, matching later input resurrected an incomplete preview row (three renders observed instead of two).

### GREEN Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts model.test.ts` - 28 of 28 tests passed.
- `pnpm --filter @browser-distill/extension test -- streaming-trie.test.ts session.test.ts controller.test.ts` - 40 of 40 tests passed.
- Service and extension now share a 1000-code-point pathological safety cap: 101 is accepted and 1001 is rejected.
- Provider exceptions fail every started, incomplete branch before the request-level error while preserving terminal branches.
- Absolute fork offsets are rebased by the parent's consumed Unicode code-point count after matching input prunes its retained text.
- Reorder overflow and conflicting duplicates remove only the affected candidate; equivalent buffered duplicates are ignored.
- Transport rejection preserves terminal candidates, clears incomplete-only state, and prevents preview resurrection.
- The expansion prompt explicitly requests 4-9 additional branches as streamed JSON Lines and labels the count as guidance only.

### Full Verification

- `pnpm --filter @browser-distill/web test` - 30 files, 181 tests passed.
- `pnpm --filter @browser-distill/web typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/extension test` - 21 files, 108 tests passed.
- `pnpm --filter @browser-distill/extension typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/shared test` - 4 files, 26 tests passed.
- `pnpm --filter @browser-distill/shared typecheck` - passed with exit code 0.
- `git diff --check` - passed.

### Self-Review

- Confirmed the service and extension use the same exported safety-cap constant rather than independent numeric limits.
- Confirmed request-level failures do not retract completed terminal branches and candidate-local failures do not affect siblings.
- Confirmed late-fork rebasing counts Unicode code points, not UTF-16 code units.
- Confirmed transport rejection removes incomplete assembler candidates before reducer filtering, so later matching input cannot resurrect them.
- Confirmed all newly reported review cases have a regression test that failed before its production change and passed afterward.

### Performance

P95 was not measured; no synthetic performance claim is made.

### Concerns

No functional blocker. Production P95 remains unmeasured and should be established with real telemetry rather than inferred from unit-test timings.

## Second Authorized Fix Wave

### Status

Complete. Seed and expansion length handling now share one pathological code-point cap, astral append deltas are schema-valid at the cap, and transport failure preservation is scoped to the current request family.

### RED Evidence

- Seed and shared protocol cycle:
  - `pnpm --filter @browser-distill/web test -- completion-stream.test.ts` failed 2 of 5 tests: a 501-emoji seed was truncated to 100 code points and a 1001-code-point seed incorrectly terminalized.
  - `pnpm --filter @browser-distill/shared test -- completion-stream.test.ts` failed 2 of 5 tests because the Unicode-safe append chunker did not exist.
- Expansion envelope cycle:
  - `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts` failed 1 of 15 tests because a 1000-emoji expansion emitted one 2000-UTF-16-unit append instead of two schema-valid appends.
- Request-family failure cycle:
  - `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts` failed 3 of 32 tests.
  - The reducer restored the old family when given no current survivors, ignored explicitly supplied current terminal survivors, and the controller kept the stale rows visible after the replacement failed before its first event.

### GREEN Evidence

- `pnpm --filter @browser-distill/web test -- completion-stream.test.ts` - 5 of 5 tests passed.
- `pnpm --filter @browser-distill/shared test -- completion-stream.test.ts` - 5 of 5 tests passed.
- `pnpm --filter @browser-distill/web test -- completion-stream-service.test.ts completion-stream.test.ts` - 20 of 20 tests passed.
- `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts` - 32 of 32 tests passed.
- A 501-code-point seed is retained and terminalized, while a 1001-code-point seed emits a candidate error and no terminal.
- The shared append splitter preserves code points, reconstructs the original text exactly, and keeps every chunk at or below 1000 UTF-16 units.
- A safety-cap-sized 1000-emoji expansion emits two 500-code-point append envelopes with contiguous sequences followed by terminal sequence 3; every envelope parses and encodes.
- Stream failure candidates are passed explicitly from the current assembler snapshot. An empty replacement family cannot restore stale pre-input rows, while terminal candidates emitted by the current family remain visible after later transport failure.

### Full Verification

- `pnpm --filter @browser-distill/web test` - 30 files, 183 tests passed.
- `pnpm --filter @browser-distill/web typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/extension test` - 21 files, 111 tests passed.
- `pnpm --filter @browser-distill/extension typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/shared test` - 4 files, 28 tests passed.
- `pnpm --filter @browser-distill/shared typecheck` - passed with exit code 0.
- `git diff --check` - passed.

### Self-Review

- Confirmed seed and expansion candidate policies both use `streamedCandidateSafetyCapCodePoints`; 50-100 remains prompt guidance only.
- Confirmed both server append emitters use `splitCompletionAppendText`, which iterates Unicode code points and bounds serialized append text by the schema's named UTF-16-unit maximum.
- Confirmed chunked append sequence numbers remain contiguous and cancellation is checked before every expansion append boundary.
- Confirmed the failure reducer never consults `state.streamCandidates` for survivors; stream callers pass the current assembler snapshot and non-stream failures pass none.
- Confirmed the controller branch-point regression consumes matching input, starts a replacement, fails before its first event, and proves stale rows are neither restored nor selectable.

### Performance

P95 was not measured; no synthetic performance claim is made.

### Concerns

No functional blocker. Production P95 remains unmeasured and should be established with real telemetry.

## Third Scoped Fix

### Status

Complete. An empty replacement-stream snapshot now falls back to valid candidates in the already-consumed local trie, while stale stream rows are cleared. A genuinely empty snapshot plus empty trie still closes and enters backoff.

### RED Evidence

- `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts` failed 2 of 33 tests before the fix.
- The reducer entered backoff instead of rendering the consumed `b` and `c` suffixes after matching input consumed `a` from terminal `ab` and `ac` candidates.
- The controller produced only the input-time suffix render and no post-failure retained-suffix render after the replacement stream failed before its first event.
- The empty-trie backoff control and current-family terminal-survivor control already passed during RED.

### GREEN Evidence

- `pnpm --filter @browser-distill/extension test -- session.test.ts controller.test.ts` - 33 of 33 tests passed.
- Failure precedence is now: current-family terminal stream survivors, then non-empty consumed local trie, then close/backoff.
- Consumed suffixes remain visible and selectable after the pre-first-event replacement failure; selecting `b` inserts only `b`, and neither `ab` nor `ac` is restored.
- Empty current survivors with an empty trie clear stale `streamCandidates`, close the popup, and enter backoff.

### Full Verification

- `pnpm --filter @browser-distill/web test` - 30 files, 183 tests passed.
- `pnpm --filter @browser-distill/web typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/extension test` - 21 files, 112 tests passed.
- `pnpm --filter @browser-distill/extension typecheck` - passed with exit code 0.
- `pnpm --filter @browser-distill/shared test` - 4 files, 28 tests passed.
- `pnpm --filter @browser-distill/shared typecheck` - passed with exit code 0.
- `git diff --check` - passed.

### Self-Review

- Confirmed current-family terminal assembler survivors retain priority over local trie fallback.
- Confirmed local fallback requires at least one complete candidate and renders through the ordinary trie path with `streamCandidates` explicitly cleared.
- Confirmed an empty trie cannot retain stale streamed rows and continues using the existing backoff schedule.
- Confirmed the controller regression waits for the post-failure render, asserts only pruned suffix text is present, and selects the real rendered suffix ID.

### Concerns

No functional blocker. Production P95 remains unmeasured.
