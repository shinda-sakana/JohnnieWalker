# Task 5 Report — One-Skill Card Worker

## Outcome

Implemented a single-flight worker that leases exactly one queued Knowledge Skill per iteration. Upserts resolve the queue `targetVersionId` back to the current persisted DB Skill/version/files; the public worker API accepts no raw page or external Skill object. All enabled preference Skills are included in the reconciliation prompt.

Structured decisions are limited to `create`, `revise`, `archive`, and `unchanged`. Card version/content, immutable Skill-version provenance, card embedding metadata/vector, and lease completion are committed in one SQLite transaction guarded by `(skillId, generation, leaseGeneration, leaseToken)`. A generation change makes the old result a no-op and returns the newest generation to pending. Model/embedding errors use ownership-safe retry with capped exponential delay and unlimited attempts.

Delete processing removes only the deleted Skill's current-card provenance and archives a card only when no persisted supporting Skill remains.

## RED / GREEN evidence

- RED: Worker test suite initially failed to load because `card-worker.ts` did not exist.
- RED: Shared prompt test failed with `buildCardReconciliationPrompt is not a function`.
- GREEN: `card-worker.test.ts`: 6/6 passed (create/index/atomic completion, retry, generation change, single-flight drain, revise/archive feedback retention, multi-Skill delete support).
- GREEN: `prompt.test.ts`: 7/7 passed.
- Regression: web Worker + services 14/14; DB 34/34.
- Typecheck: shared, DB, and web all exited 0.

## Files

- `apps/web/src/server/card-worker.ts`
- `apps/web/src/server/card-worker.test.ts`
- `apps/web/src/server/model.ts`
- `apps/web/src/server/services.ts`
- `packages/db/src/index.ts`
- `packages/shared/src/contracts.ts`
- `packages/shared/src/prompt.ts`
- `packages/shared/src/prompt.test.ts`

## Self-review

- Queue attempts remain cumulative while a row exists; success deletes the row; no permanent retry ceiling was added.
- Feedback stays on the stable card row while revisions append immutable versions.
- Real in-memory SQLite and sqlite-vec are used; only external model/embed boundaries are mocked.
- `wake()` is single-flight and drains until no eligible item exists; `runOne()` leases at most one item.

## Concerns

- The legacy `cards.job_id` constraint requires a reserved internal succeeded job/page for worker-created cards. It is created transactionally and does not expose raw webpage input to generation.
- Skill indexing occurs before model reconciliation, while the required card version/provenance/card-vector/queue publication boundary is atomic. On a later model failure the Skill index is already fresh, and the queue safely retries.

## Commit

Task 5 commit: `feat: reconcile cards from queued skills` (the commit containing this report).
