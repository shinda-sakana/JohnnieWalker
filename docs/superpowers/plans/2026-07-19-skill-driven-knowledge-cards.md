# Skill-Driven Knowledge Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Decouple page distillation from knowledge cards and build a durable, Skill-driven, preference-aware card pipeline with local similarity retrieval, live admin refresh, improved Skill browsing, and safe business-data reset.

**Architecture:** Page distillation commits only Knowledge Skill mutations and coalesced queue entries. A single asynchronous worker leases one Skill at a time, updates local sqlite-vec embeddings, reconciles globally similar versioned cards with all enabled preference Skills, and publishes database-backed SSE invalidations. Stable card rows retain feedback while immutable versions retain content and Skill provenance.

**Tech Stack:** TypeScript 5.8, Next.js, React, Vitest, better-sqlite3, sqlite-vec, Vercel AI SDK embeddings and structured generation, Zod, Server-Sent Events.

## Global Constraints

- Knowledge cards are generated only from persisted Knowledge Skills, never directly from raw pages.
- Distillation succeeds after Skill mutations and their queue writes commit; it never waits for card processing.
- Queue consumption is fully asynchronous and processes one Skill per iteration.
- Similarity defaults to `0.82`; Top-K defaults to `5`; retrieval is global across domains.
- Card updates preserve card ID, like/dislike state, and favorite state, and append immutable versions.
- Preference learning consumes only like/dislike; favorites never train preferences.
- Every enabled preference Skill guides extraction but cannot override Knowledge Skill facts.
- Clear-all preserves settings, API keys, and model-provider configuration.
- Preserve unrelated uncommitted JohnnieWalker branding changes in the existing worktree.

---

## File Map

- `packages/shared/src/contracts.ts`: shared schemas and public types for Skill-only distillation, cards, queue status, settings, and reset confirmation.
- `packages/shared/src/prompt.ts`: Skill-only distillation and preference-aware card reconciliation prompts.
- `packages/db/src/index.ts`: schema migration plus focused repository methods for cards, queue, vectors metadata, feedback, and reset.
- `packages/db/src/repository.test.ts`: migration, transaction, queue, history, feedback, and reset coverage.
- `packages/db/src/knowledge-retrieval.ts`: deterministic chunking and sqlite-vec adapter beside the owning SQLite connection.
- `apps/web/src/server/card-worker.ts`: one-item lease/embedding/reconciliation loop.
- `apps/web/src/server/card-events.ts`: global invalidation hub.
- `apps/web/src/server/card-stream.ts`: reconnect-safe SSE snapshot stream.
- `apps/web/src/server/services.ts`: Skill-only distillation, atomic queue writes, and preference review.
- `apps/web/src/server/model.ts`: embedding and card-reconciliation gateway methods.
- `apps/web/src/server/runtime.ts`: worker lifecycle and shared event hub.
- `apps/web/src/app/api/knowledge-cards/events/route.ts`: SSE endpoint.
- `apps/web/src/app/api/settings/data/route.ts`: typed destructive reset endpoint.
- `apps/web/src/app/cards/card-explorer.tsx`: live feedback/card-history client UI.
- `apps/web/src/app/knowledge-skills/preview.tsx`: domain filtering and query synchronization.
- `apps/web/src/app/settings/data-reset.tsx`: typed reset confirmation UI.
- `apps/web/src/app/globals.css`: preview scrolling and new control styles.

### Task 1: Make Distillation Output Skill-Only

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/contracts.test.ts`
- Modify: `packages/shared/src/prompt.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `DomainDistillResult = { skillOperations: DomainSkillOperation[] }`.
- Produces: `ModelGateway.distill(prompt): Promise<DomainDistillResult>` without a `cards` field.

- [ ] **Step 1: Write failing schema and prompt tests**

```ts
expect(domainDistillResultSchema.parse({ skillOperations: [] })).toEqual({ skillOperations: [] })
expect(() => domainDistillResultSchema.parse({ cards: [], skillOperations: [] })).toThrow()
expect(buildDistillPrompt(page, [], [])).toContain("Do not create knowledge cards")
```

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `pnpm --filter @browser-distill/shared test -- src/contracts.test.ts src/prompt.test.ts`

Expected: FAIL because cards remain in the schema/instructions.

- [ ] **Step 3: Remove card output from the shared schema and model instruction**

```ts
export const domainDistillResultSchema = z.object({
  skillOperations: z.array(domainSkillOperationSchema),
}).strict()
```

Change the model instruction to the exact top-level shape `{"skillOperations": [...]}` and explicitly prohibit card output.

- [ ] **Step 4: Run shared and model tests**

Run: `pnpm --filter @browser-distill/shared test && pnpm --filter @browser-distill/web test -- src/server/model.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src apps/web/src/server/model.ts apps/web/src/server/model.test.ts
git commit -m "refactor: make distillation skill-only"
```

### Task 2: Add Versioned Cards, Settings, and Durable Queue Schema

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `packages/db/package.json`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Produces: `enqueueKnowledgeSkillChange(skillId, versionId, operation)`.
- Produces: `leaseKnowledgeSkillChange(now, leaseMs)` and generation-safe completion/retry methods.
- Produces: `getCardSettings()` with `{ similarityThreshold: number; topK: number }`.
- Produces stable card rows plus immutable `KnowledgeCardVersion` records.

- [ ] **Step 1: Add sqlite-vec and write failing repository tests**

Run: `pnpm add sqlite-vec --filter @browser-distill/db`

Add tests proving: legacy-card migration creates exactly one initial version; enqueue coalesces by Skill ID; processing plus a newer generation returns to pending; expired leases recover; version updates retain feedback; settings default to `0.82` and `5`.

```ts
db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
db.enqueueKnowledgeSkillChange("skill-1", "v2", "upsert")
expect(db.listKnowledgeSkillQueue()).toMatchObject([
  { skillId: "skill-1", targetVersionId: "v2", status: "pending", generation: 2 },
])
```

- [ ] **Step 2: Verify repository tests fail**

Run: `pnpm --filter @browser-distill/db test -- src/repository.test.ts`

Expected: FAIL because queue/version APIs do not exist.

- [ ] **Step 3: Implement idempotent schema migration and repository methods**

Create tables `knowledge_card_versions`, `knowledge_card_skill_sources`, `knowledge_skill_queue`, and embedding metadata. Add nullable `current_version_id` and `archived_at` card columns using `PRAGMA table_info` guards. Extend settings with guarded columns `card_similarity_threshold REAL NOT NULL DEFAULT 0.82` and `card_similarity_top_k INTEGER NOT NULL DEFAULT 5`.

Use a generation-checked completion statement:

```sql
DELETE FROM knowledge_skill_queue
WHERE skill_id = ? AND generation = ? AND status = 'processing'
```

If it changes zero rows, update the latest row to `pending` without changing its target version.

- [ ] **Step 4: Run DB tests and typecheck**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/db typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db packages/shared/src/contracts.ts pnpm-lock.yaml
git commit -m "feat: persist versioned cards and skill queue"
```

### Task 3: Atomically Enqueue Every Knowledge Skill Mutation

**Files:**
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/services.test.ts`

**Interfaces:**
- Consumes: Task 2 queue repository methods.
- Produces: `applyDomainSkillOperations(operations, source)` that commits Skill versions and queue rows together.

- [ ] **Step 1: Write failing service and rollback tests**

Assert that create/update/delete operations enqueue their committed target versions, unchanged operations do not enqueue, and an injected queue-write failure rolls back the Skill mutation. Assert `distillPage` no longer calls `completeJob` with cards.

- [ ] **Step 2: Verify failures**

Run: `pnpm --filter @browser-distill/web test -- src/server/services.test.ts && pnpm --filter @browser-distill/db test -- src/repository.test.ts`

Expected: FAIL on missing atomic mutation API.

- [ ] **Step 3: Move mutation and enqueue into one DB transaction**

Return only mutation decisions from `distillPage`. Mark its legacy job/session successful without inserting cards. Route manual Knowledge Skill mutations through the same transaction API.

- [ ] **Step 4: Run focused tests and typechecks**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/web test -- src/server/services.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src apps/web/src/server/services.ts apps/web/src/server/services.test.ts
git commit -m "feat: enqueue knowledge skill mutations"
```

### Task 4: Implement Local Similarity Retrieval

**Files:**
- Create: `packages/db/src/knowledge-retrieval.ts`
- Create: `packages/db/src/knowledge-retrieval.test.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `KnowledgeRetriever.indexSkill(version, embedding): void`.
- Produces: `KnowledgeRetriever.removeSkill(skillId): void`.
- Produces: `KnowledgeRetriever.findSimilarCards(vector, { threshold, topK }): CardCandidate[]`.
- Produces: `ModelGateway.embedMany(values: string[]): Promise<number[][]>`.

- [ ] **Step 1: Write deterministic chunk and retrieval tests**

Test stable chunk IDs from `skillId/versionId/path/index/contentHash`, global cross-domain results, exact Top-K, and cosine conversion `maxDistance = 1 - threshold`.

```ts
expect(cosineDistanceLimit(0.82)).toBeCloseTo(0.18)
expect(results.map(result => result.cardId)).toEqual(["closest", "second"])
```

- [ ] **Step 2: Run and verify failure**

Run: `pnpm --filter @browser-distill/db test -- src/knowledge-retrieval.test.ts`

Expected: FAIL because the adapter is absent.

- [ ] **Step 3: Implement the sqlite-vec adapter and embedding gateway**

Load sqlite-vec once per database connection. Bind Float32 vectors, filter `distance <= ?`, order ascending, and apply `LIMIT ?`. Record model and dimension; return stale status instead of querying incompatible vectors.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter @browser-distill/db test -- src/knowledge-retrieval.test.ts && pnpm --filter @browser-distill/web test -- src/server/model.test.ts && pnpm --filter @browser-distill/db typecheck && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/package.json apps/web/src/server/model.ts apps/web/src/server/model.test.ts pnpm-lock.yaml
git commit -m "feat: add local card similarity retrieval"
```

### Task 5: Build the One-Skill Card Worker

**Files:**
- Create: `apps/web/src/server/card-worker.ts`
- Create: `apps/web/src/server/card-worker.test.ts`
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/services.ts`

**Interfaces:**
- Produces: `createCardWorker(deps).wake(): void`, `.runOne(): Promise<boolean>`, `.stop(): Promise<void>`.
- Produces structured decisions `create`, `revise`, `archive`, and `unchanged`.

- [ ] **Step 1: Write failing worker tests**

Cover: one lease per iteration; all enabled preference Skills reach the prompt; create/revise/archive/no-op; retained feedback; multi-Skill provenance; generation changed during processing; capped exponential retry; delete with remaining support; worker continues until queue empty.

- [ ] **Step 2: Verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/server/card-worker.test.ts && pnpm --filter @browser-distill/shared test -- src/prompt.test.ts`

Expected: FAIL because worker contracts are missing.

- [ ] **Step 3: Implement reconciliation schema, prompt, and worker**

Use a single-flight promise so concurrent `wake()` calls cannot create multiple consumers. `runOne()` returns `false` when no eligible work exists. Commit card content, provenance, vector metadata, and generation-safe task completion in one transaction before publishing.

- [ ] **Step 4: Run focused and repository tests**

Run: `pnpm --filter @browser-distill/web test -- src/server/card-worker.test.ts src/server/services.test.ts && pnpm --filter @browser-distill/db test`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server packages/shared/src packages/db/src
git commit -m "feat: reconcile cards from queued skills"
```

### Task 6: Add Card SSE and Runtime Lifecycle

**Files:**
- Create: `apps/web/src/server/card-events.ts`
- Create: `apps/web/src/server/card-stream.ts`
- Create: `apps/web/src/server/card-stream.test.ts`
- Create: `apps/web/src/app/api/knowledge-cards/events/route.ts`
- Modify: `apps/web/src/server/runtime.ts`
- Modify: `apps/web/src/instrumentation.ts`

**Interfaces:**
- Produces: global `cardEvents.publish()` / `subscribe(listener)`.
- Produces SSE `snapshot` invalidations containing queue counts and a monotonic revision.

- [ ] **Step 1: Write failing stream tests**

Prove initial snapshot, change notification, heartbeat, abort cleanup, and reconnect snapshot from database state.

- [ ] **Step 2: Verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/server/card-stream.test.ts`

Expected: FAIL because card SSE does not exist.

- [ ] **Step 3: Implement hub, stream, route, and runtime wake-up**

Follow the existing session SSE framing. Start one runtime worker, recover expired leases, enqueue existing unindexed Skills idempotently, and wake the worker after committed Skill changes. Ensure `resetRuntime()` stops the worker and closes the database.

- [ ] **Step 4: Run SSE/runtime tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/card-stream.test.ts src/server/session-stream.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server apps/web/src/app/api/knowledge-cards apps/web/src/instrumentation.ts
git commit -m "feat: stream knowledge card updates"
```

### Task 7: Finish Feedback, Preference Review, and Live Card UI

**Files:**
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/services.test.ts`
- Modify: `apps/web/src/app/cards/page.tsx`
- Create: `apps/web/src/app/cards/card-explorer.tsx`
- Create: `apps/web/src/app/cards/card-explorer.test.ts`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: Task 6 card SSE.
- Produces mutually exclusive like/dislike and independent favorite controls.

- [ ] **Step 1: Write failing feedback and UI tests**

Assert switching like to dislike records the new signal, favorite records no preference-training input, review reads only unconsumed like/dislike events, and all enabled preference Skills are supplied. UI tests assert SSE refetch preserves selected filter and expanded card ID.

- [ ] **Step 2: Verify failure**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/web test -- src/server/services.test.ts src/app/cards/card-explorer.test.ts`

Expected: FAIL on current feedback/review behavior.

- [ ] **Step 3: Implement feedback semantics, multi-Skill review, history, and live UI**

Keep `favorite` independent from `preference: "like" | "dislike" | null`. Render card version history and supporting Skill links. On SSE invalidation, refetch data without replacing stable client selection keys.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/web test -- src/server/services.test.ts src/app/cards/card-explorer.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src apps/web/src/server/services.ts apps/web/src/server/services.test.ts apps/web/src/app/cards apps/web/src/app/globals.css
git commit -m "feat: add preference-aware live cards"
```

### Task 8: Add Knowledge Skill Domain Filtering and Fix Preview Scrolling

**Files:**
- Modify: `apps/web/src/app/knowledge-skills/page.tsx`
- Modify: `apps/web/src/app/knowledge-skills/preview.tsx`
- Modify: `apps/web/src/app/knowledge-skills/skill-browser.ts`
- Modify: `apps/web/src/app/knowledge-skills/skill-browser.test.ts`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Produces URL state `?domain=<hostname>&skill=<skill-id>`.

- [ ] **Step 1: Write failing filter and layout tests**

Test default all-domains, selected-domain filtering, fallback to first matching Skill, and preservation of both query parameters. Assert `.package-workspace` does not use `overflow: hidden`, preview uses `overflow: auto`, and grid children allow shrinkage.

- [ ] **Step 2: Verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/app/knowledge-skills/skill-browser.test.ts`

Expected: FAIL on missing filter and clipped layout rule.

- [ ] **Step 3: Implement domain pills, query synchronization, and scrolling**

Reuse read-session pill styling. Set `.package-workspace { overflow: visible; }`, add `min-height: 0; min-width: 0` to grid children, `.document-scroll { overflow: auto; }`, and independent sidebar scrolling.

- [ ] **Step 4: Run tests and perform browser verification**

Run: `pnpm --filter @browser-distill/web test -- src/app/knowledge-skills/skill-browser.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS. With an in-app browser open, verify mouse-wheel scrolling reaches the final preview line and the file sidebar scrolls without moving the preview.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/knowledge-skills apps/web/src/app/globals.css
git commit -m "feat: filter and scroll knowledge skills"
```

### Task 9: Add Settings Controls and Safe Full Data Reset

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `apps/web/src/app/api/settings/route.ts`
- Create: `apps/web/src/app/api/settings/data/route.ts`
- Create: `apps/web/src/app/api/settings/data/route.test.ts`
- Modify: `apps/web/src/app/settings/page.tsx`
- Create: `apps/web/src/app/settings/data-reset.tsx`
- Create: `apps/web/src/app/settings/data-reset.test.ts`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Produces: `clearBusinessData()` that preserves the single settings row and external environment/config files.
- Produces: `DELETE /api/settings/data` accepting exactly `{ confirmation: "CLEAR ALL DATA" }`.

- [ ] **Step 1: Write failing repository, route, and UI tests**

Seed every business table, settings values, and model configuration. Assert a wrong phrase returns `400`; the exact phrase clears every business row and vector/queue record; settings remain byte-for-byte equal; worker is stopped during the transaction and restarted after success; UI disables submit until the exact phrase is entered.

- [ ] **Step 2: Verify failure**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/web test -- src/app/api/settings/data/route.test.ts src/app/settings/data-reset.test.ts`

Expected: FAIL because reset APIs do not exist.

- [ ] **Step 3: Implement settings fields and fixed-scope reset**

Validate settings with `similarityThreshold` in `(0, 1]` and integer `topK` in `[1, 50]`. The reset endpoint must call a fixed repository transaction and must never accept table names. Stop and await the worker, clear business tables in foreign-key-safe order, resume it, increment card-event revision, and return `{ cleared: true }`.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/web test -- src/app/api/settings/data/route.test.ts src/app/settings/data-reset.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/contracts.ts packages/db/src apps/web/src/app/api/settings apps/web/src/app/settings apps/web/src/app/globals.css
git commit -m "feat: add card settings and data reset"
```

### Task 10: Migration Smoke Test and Full Verification

**Files:**
- Create: `apps/web/scripts/smoke-skill-card-worker.ts`
- Modify: `apps/web/package.json`
- Modify: `README.md`
- Modify: `DESIGN.md`

**Interfaces:**
- Consumes all prior tasks.
- Produces a repeatable local smoke test for Skill mutation through SSE-visible card change.

- [ ] **Step 1: Add a failing end-to-end smoke harness**

The script creates a temporary SQLite database, seeds a legacy card and two cross-domain Skills, applies a Skill revision, runs the real worker with deterministic fake embeddings/model output, verifies version retention and feedback, invokes clear-all, and verifies settings survive.

- [ ] **Step 2: Run the smoke test and fix integration defects**

Run: `pnpm --filter @browser-distill/web smoke:skill-cards`

Expected before integration fixes: FAIL at the first mismatched interface. Apply only the minimal wiring changes needed until PASS.

- [ ] **Step 3: Update architecture documentation**

Document the Skill-only distillation boundary, queue recovery behavior, sqlite-vec dependency, SSE refresh model, settings, and destructive reset phrase. Preserve the current JohnnieWalker naming in both documents.

- [ ] **Step 4: Run complete verification**

Run:

```bash
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/shared typecheck
pnpm --filter @browser-distill/db test
pnpm --filter @browser-distill/db typecheck
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/web build
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
pnpm --filter @browser-distill/extension build
pnpm --filter @browser-distill/web smoke:skill-cards
git diff --check
```

Expected: all commands exit `0`. Revert only generated `apps/web/next-env.d.ts` changes if Next.js modifies that file; do not discard user changes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/scripts/smoke-skill-card-worker.ts apps/web/package.json README.md DESIGN.md pnpm-lock.yaml
git commit -m "docs: finalize skill-driven card pipeline"
```

## Manual Acceptance Checklist

- Distilling a page returns Skill changes without any card payload.
- Multiple rapid edits of one Skill result in one queued latest generation.
- The worker processes one Skill at a time and survives a forced restart.
- A changed Skill revises a cross-domain similar card at threshold `0.82` and retains its ID and reactions.
- Every enabled preference Skill appears in reconciliation input; favorites do not appear in preference review input.
- The cards page refreshes over SSE without losing UI state.
- Knowledge Skill domain filtering preserves `domain` and `skill` in the URL.
- Both file sidebar and long preview scroll to their ends without clipping.
- `CLEAR ALL DATA` removes all business data and preserves settings and API/model configuration.
