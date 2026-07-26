# Task 1 Report: Incremental Expansion JSONL Parser

## Status

Complete.

## Commit

`feat(completion): parse branch previews incrementally`

## Files changed

- `apps/web/src/server/completion-expansion-stream.ts`
- `apps/web/src/server/completion-expansion-stream.test.ts`

## Test commands and results

- `pnpm --filter @browser-distill/web test -- completion-expansion-stream.test.ts` — 6 tests passed.
- `pnpm --filter @browser-distill/web typecheck` — passed.

## Self-review

- Confirmed the parser emits only changed previews, holds partial JSON escapes until they decode, and emits a terminal only for non-empty valid JSONL values.
- Confirmed malformed, empty, interrupted, and oversized lines are candidate-local failures, with parsing resuming at the following line.
- Confirmed the incomplete-line buffer is capped at 64 KiB and checked the diff for whitespace errors.

## Concerns

None for this isolated parser task.

## Fix round 1

### Root cause and fix

Separate UTF-8 encoding of adjacent chunks counted a high and low surrogate as two replacement characters. The cap calculation now corrects that pair to its combined UTF-8 length, and preview extraction waits for the low surrogate rather than exposing an incomplete literal character.

### Coverage added

- Literal astral Unicode split exactly between its surrogate halves.
- An exact 64 KiB JSONL line with that same split boundary.

### Commands and output

- `pnpm --filter @browser-distill/web test -- completion-expansion-stream.test.ts` — `1 passed`, `8 passed`.
- `pnpm --filter @browser-distill/web typecheck` — exit code `0`.
- `git diff --check` — exit code `0`.
