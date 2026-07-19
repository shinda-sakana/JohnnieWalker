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

## Dual-review follow-up

- Archive and delete-without-support now remove card vec mapping/vector/metadata in the same transaction; retrieval also excludes archived rows defensively.
- `wake()` records dirty wakeups while a consumer exists and performs another drain across the idle/finally race window.
- Revise/archive targets must be supplied candidates, and DB writes compare the candidate's expected current version.
- Migrates legacy `cards.job_id NOT NULL` files idempotently to nullable job provenance. Worker cards use `NULL`; no internal page/job is fabricated. A real file reopen test preserves legacy card, feedback, version migration, page, and job rows.
- Every Skill chunk vector is queried; candidates are deduplicated by card ID using minimum distance, globally sorted, and globally limited by top-K.
- Lease/retry durations are validated as finite positive safe bounded integers; exponential delay and retry timestamp arithmetic are clamped without a retry ceiling.

Follow-up RED evidence included the idle/finally wake race leaving a pending row before dirty-wake handling. New focused tests cover archived retrieval exclusion, hallucinated targets, second-chunk-only similarity, legacy file migration, invalid timing configuration, and 40 accumulated attempts.

## Provenance and authority follow-up

- Similar-card prompt entries now include the candidate current version's complete persisted provenance (`skillId`, `skillVersionId`, name, and domain), loaded by the worker from the real DB.
- Revision validation requires the complete still-supporting source set: non-trigger sources retain their exact persisted versions and the triggering Skill is replaced/added at the queued persisted target version. DB commit continues independently verifying every source version exists.
- The prompt states that Preference Skills may affect only topic emphasis, detail, and expression; persisted Knowledge Skill facts remain authoritative on conflict and must never be rewritten for preference alignment.
- Card settings are explicitly translated to retriever `{ threshold: similarityThreshold, topK }` options.

RED evidence: prompt tests initially lacked both existing source IDs and the authority contract; the real worker gateway prompt lacked both persisted sources; the retriever spy received `similarityThreshold` instead of `threshold`. Focused GREEN: shared prompt 7/7 and worker 13/13.

## Strict per-iteration provenance follow-up

- Create decisions now require a duplicate-free exact singleton source set equal to the queued trigger Skill/version. Missing and extra sources enter ownership-safe retry.
- Revise decisions require strict set equality with current non-trigger provenance plus the queued trigger target version; arbitrary extra persisted sources are rejected.
- Archive is rejected while any current non-trigger source remains. The DB transaction independently checks expected card version and absence of non-trigger support before changing state/removing vectors, protecting the model-validation-to-commit race.

Tests were updated to build multi-source provenance through sequential single-Skill revisions rather than illegal multi-source creates. New focused cases cover create missing/extra, revise extra, multi-source archive retry, and the existing single-source archive success regression. Focused GREEN: worker 16/16.
