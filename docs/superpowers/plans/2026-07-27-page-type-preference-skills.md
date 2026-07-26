# Page-type Preference Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learn preference Skills from explicit per-page distillation requirements grouped by detected page type, while removing likes, dislikes, and feedback-driven scheduled review without affecting favorites or primary knowledge distillation.

**Architecture:** Domain knowledge distillation commits first. A separate best-effort preference model step runs only for a non-empty trusted requirement and consumes page classification, normalized root domain, and existing preference Skills. SQLite keeps existing preference Skill/version tables, migrates away obsolete feedback state, and records preference outcomes in the existing session result JSON.

**Tech Stack:** TypeScript, Zod, Vitest, Next.js, React, better-sqlite3, AI SDK, pnpm monorepo.

## Global Constraints

- Preference Skills are grouped primarily by the stable `kind + family` pair.
- Normalized root domains are provenance and applicability context, not the primary grouping key.
- Only a non-empty trusted `distillRequirement` may trigger preference learning.
- Page text, generated cards, and knowledge Skill content must not independently create a preference.
- Preference review runs after primary knowledge Skill commit and failure must not fail or roll back primary distillation.
- Favorites remain supported exactly as before.
- Existing preference Skills and version history must survive migration.
- Historical like/dislike feedback and review records are deleted, not converted.

---

### Task 1: Shared contracts and preference-review prompt

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/contracts.test.ts`
- Test: `packages/shared/src/prompt.test.ts`

**Interfaces:**
- Produces: `PreferencePageClassification`, optional `PageInput.classification`, `PreferenceReviewResult`, and `buildPreferenceReviewPrompt(input)`.
- Removes: card `preference`, preference mutations from `FeedbackPatch`, `ReviewFeedback`, legacy `reviewResultSchema`, and `buildReviewPrompt`.

- [ ] **Step 1: Write failing contract tests**

Add tests proving that a card with `preference` is stripped/rejected according to the schema's established strictness, a feedback patch must be `{ favorite: boolean }`, page input accepts `{ classification: { kind, family, confidence } }`, and preference results accept exactly these decisions:

```ts
{ operation: "create", name: "技术文档偏好", content: "...", rationale: "新增技术文档偏好" }
{ operation: "update", skillId: "skill-1", content: "...", rationale: "补充证据要求" }
{ operation: "unchanged", rationale: "现有偏好已覆盖" }
```

Assert that `update` without `skillId`, `create` without `name`, and any result without a rationale fail validation.

- [ ] **Step 2: Run shared contract tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- contracts.test.ts`

Expected: FAIL because classification and preference-review schemas do not exist and feedback still accepts `preference`.

- [ ] **Step 3: Implement minimal schemas and exported types**

Define a compact page classification schema using the document-reader enum values without introducing a package cycle:

```ts
export const preferencePageClassificationSchema = z.object({
  kind: z.string().trim().min(1).max(80),
  family: z.string().trim().min(1).max(80),
  confidence: z.number().min(0).max(1),
})

export const preferenceReviewResultSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), name: z.string().trim().min(1).max(100), content: z.string().trim().min(1).max(12_000), rationale: z.string().trim().min(1).max(2_000) }),
  z.object({ operation: z.literal("update"), skillId: z.string().min(1), content: z.string().trim().min(1).max(12_000), rationale: z.string().trim().min(1).max(2_000) }),
  z.object({ operation: z.literal("unchanged"), rationale: z.string().trim().min(1).max(2_000) }),
])
```

Extend `pageInputSchema` with optional `classification`; remove card `preference`; reduce `feedbackPatchSchema` to a required favorite mutation; export inferred types from `contracts.ts` and `index.ts`.

- [ ] **Step 4: Write failing prompt tests**

Test that `buildPreferenceReviewPrompt` includes the exact trusted requirement, `technical-docs/article`, confidence, `example.com`, and current Skill IDs/content; test that it states page/source text is not preference evidence and requests one `create|update|unchanged` result.

- [ ] **Step 5: Run prompt tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- prompt.test.ts`

Expected: FAIL because `buildPreferenceReviewPrompt` does not exist.

- [ ] **Step 6: Implement the prompt and remove legacy feedback prompt code**

Add:

```ts
export function buildPreferenceReviewPrompt(input: {
  requirement: string
  classification: { kind: string; family: string; confidence: number }
  domain: string
  skills: Array<{ id: string; name: string; content: string }>
}): string
```

The prompt must mark the requirement as trusted, all existing Skill content as reference state, forbid deriving preferences from page content, describe page-type-first grouping and domain provenance, and demand strict JSON for one operation. Remove `buildReviewPrompt` and legacy feedback types/schema.

- [ ] **Step 7: Run shared tests and typecheck**

Run: `pnpm --filter @browser-distill/shared test && pnpm --filter @browser-distill/shared typecheck`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/shared/src
git commit -m "refactor: define page-type preference review contract"
```

### Task 2: SQLite migration and favorite-only repository

**Files:**
- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/repository.test.ts`

**Interfaces:**
- Consumes: favorite-only `FeedbackPatch` from Task 1.
- Produces: `updateFavorite(cardId: string, favorite: boolean)`, `activeSkills()` entries including stable Skill IDs, and content-identical version suppression for preference updates.
- Removes: `getFeedbackSince`, `lastSuccessfulFeedbackId`, `createReview`, `finishReview`, `listReviews`, and feedback/review types.

- [ ] **Step 1: Write migration and repository tests**

Create an in-memory legacy schema fixture containing a liked, favorited card, feedback events, reviews, old settings, an existing preference Skill/version, card version, and card source. Open it through `DistillDatabase`, then assert:

```ts
expect(tableColumns(db, "cards")).not.toContain("preference")
expect(tableNames(db)).not.toContain("feedback_events")
expect(tableNames(db)).not.toContain("reviews")
expect(tableColumns(db, "settings")).toEqual(expect.arrayContaining(["card_similarity_threshold", "card_similarity_top_k"]))
expect(database.listCards()[0].favorite).toBe(true)
expect(database.listSkills()[0].name).toBe("现有偏好")
```

Also test that changing favorite persists, adding identical Skill content creates no new version, and changed content creates one version with its rationale.

- [ ] **Step 2: Run DB tests and verify RED**

Run: `pnpm --filter @browser-distill/db test -- repository.test.ts`

Expected: FAIL because obsolete schema remains and identical updates always create a version.

- [ ] **Step 3: Implement idempotent schema migration**

After initial table creation/column compatibility checks, inspect `PRAGMA table_info`. Drop the obsolete feedback/review tables before rebuilding their referenced card table. If `cards.preference` exists, rebuild `cards` in one foreign-key-safe transaction with these retained columns:

```sql
id, job_id, title, summary, key_points, tags, source_context,
favorite, created_at, current_version_id, archived_at
```

Copy retained data, preserve IDs, recreate relevant indexes, and restore foreign-key enforcement. Drop `feedback_events` and `reviews`. Rebuild `settings` as:

```sql
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  card_similarity_threshold REAL NOT NULL DEFAULT 0.82,
  card_similarity_top_k INTEGER NOT NULL DEFAULT 5
)
```

Copy existing similarity values and ensure row `id=1` exists. The migration must be safe on both fresh and already-migrated databases.

- [ ] **Step 4: Remove preference state from card mapping and mutation**

Remove `preference` from `CardDraft`, card construction, selects/mappers, and nullable-job migration. Replace `updateFeedback` with favorite-only behavior that updates `cards.favorite` and returns the card without creating an event.

- [ ] **Step 5: Make preference Skill updates content-idempotent**

Change `addSkillVersion` to compare the active version content first and return a structured outcome:

```ts
{ changed: false, versionId: activeVersionId }
{ changed: true, versionId: newVersionId }
```

Include `id` in `activeSkills()` so the review model can target existing Skills.

- [ ] **Step 6: Remove feedback/review persistence APIs and update settings mapping**

Delete obsolete repository methods and types. `getSettings`/`updateSettings` read and write only `{ similarityThreshold, topK }`.

- [ ] **Step 7: Run DB tests and typecheck**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/db typecheck`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/db/src/index.ts packages/db/src/repository.test.ts
git commit -m "refactor: remove card preference feedback storage"
```

### Task 3: Request-time best-effort preference learning

**Files:**
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/document-sessions.ts`
- Test: `apps/web/src/server/services.test.ts`
- Test: `apps/web/src/server/model.test.ts`
- Test: `apps/web/src/server/document-sessions.test.ts`

**Interfaces:**
- Consumes: `buildPreferenceReviewPrompt`, `preferenceReviewResultSchema`, classification from `PageInput`, and ID-bearing `activeSkills()`.
- Produces: `PreferenceReviewOutcome` and `distillPage()` result field `preferenceReview`.
- Removes: `ModelGateway.review` using the legacy feedback contract and `services.runReview`.

- [ ] **Step 1: Write service RED tests for skip, create, update, unchanged, and failure**

Use the existing fake database/model patterns to prove:

- missing/blank requirement does not call `model.reviewPreference`;
- a requirement calls it only after domain operations are applied;
- prompt input contains `technical-docs/article`, confidence, normalized domain, and existing Skills;
- create persists a Skill;
- update adds a version to the targeted Skill;
- identical update returns `unchanged` without a new version;
- explicit unchanged writes nothing;
- thrown model/validation/database errors return `{ status: "failed" }` while `distillPage` resolves and knowledge Skill changes remain committed.

- [ ] **Step 2: Run service tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/services.test.ts`

Expected: FAIL because request-time preference review is absent.

- [ ] **Step 3: Implement the gateway and outcome types**

Replace the legacy review method with:

```ts
reviewPreference(prompt: string): Promise<PreferenceReviewResult>
```

Define:

```ts
type PreferenceReviewOutcome =
  | { status: "skipped"; rationale: string }
  | { status: "created" | "updated"; skillId: string; versionId: string; rationale: string }
  | { status: "unchanged"; skillId?: string; versionId?: string; rationale: string }
  | { status: "failed"; error: string }
```

- [ ] **Step 4: Implement post-commit preference review**

After domain Skill commit/materialization and run recording, trim the requirement. Return `skipped` if empty. Otherwise use supplied classification or `{ kind: "generic", family: "generic", confidence: 0.5 }`, call `reviewPreference`, validate its result, verify update targets an existing preference Skill, and create/update through the repository. Wrap only this preference section in `try/catch`; sanitize the error and retain the successful domain result.

- [ ] **Step 5: Write and run model adapter RED test**

Assert the model gateway sends the new strict preference result instruction to structured generation and validates its output.

Run: `pnpm --filter @browser-distill/web test -- src/server/model.test.ts`

Expected: FAIL because the gateway still exposes legacy review output.

- [ ] **Step 6: Implement `reviewPreference` in the DeepSeek gateway**

Use `preferenceReviewResultSchema` and a strict instruction matching the three-operation contract. Keep existing retry/error behavior.

- [ ] **Step 7: Write progressive-session classification/outcome RED tests**

Assert `document-sessions` passes `context.classification` into `distill`, persists the returned `preferenceReview` in result JSON, and still marks the session succeeded when that outcome is `failed`.

- [ ] **Step 8: Run the session test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/document-sessions.test.ts`

Expected: FAIL because classification is currently reduced to a description string.

- [ ] **Step 9: Pass classification through the progressive flow**

Set `classification: { kind, family, confidence }` on the `PageInput` passed to `distill`. Preserve the returned preference outcome in the existing session result JSON.

- [ ] **Step 10: Run targeted web tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/services.test.ts src/server/model.test.ts src/server/document-sessions.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add apps/web/src/server
git commit -m "feat: learn preferences during page distillation"
```

### Task 4: Remove scheduler, review API, and obsolete settings

**Files:**
- Modify: `apps/web/src/server/runtime.ts`
- Modify: `apps/web/src/instrumentation.ts`
- Modify: `apps/web/src/app/api/settings/route.ts`
- Delete: `apps/web/src/app/api/reviews/route.ts`
- Modify: `apps/web/src/app/settings/page.tsx`
- Test: `apps/web/src/server/runtime.test.ts`
- Test: `apps/web/src/instrumentation.test.ts`
- Create: `apps/web/src/app/api/settings/route.test.ts`

**Interfaces:**
- Consumes: `{ similarityThreshold, topK }` settings from Task 2.
- Removes: `startScheduler`, `runSchedulerTick`, review API, auto-review toggle, review interval input, and review history rendering.

- [ ] **Step 1: Write failing runtime/settings tests**

Assert runtime exports no scheduled review behavior, instrumentation does not start it, GET `/api/settings` returns only similarity fields, PATCH rejects review fields through the shared schema, and settings page source contains neither `autoReviewEnabled` nor `reviewIntervalMinutes` nor `/api/reviews`.

- [ ] **Step 2: Run targeted tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/runtime.test.ts src/instrumentation.test.ts src/app/api/settings/route.test.ts`

Expected: FAIL because scheduler and review settings remain.

- [ ] **Step 3: Remove scheduler and review route**

Delete scheduler globals/functions and their instrumentation call. Delete the reviews route. Do not replace them with a timer; request-time learning is invoked only by `distillPage`.

- [ ] **Step 4: Reduce settings API and UI**

Use the favorite/card settings schema containing only:

```ts
{ similarityThreshold: number; topK: number }
```

Remove automatic review controls, interval controls, manual-review action, and review history. Retain similarity threshold and top-K controls and their existing validation.

- [ ] **Step 5: Run targeted tests and web typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/runtime.test.ts src/instrumentation.test.ts src/app/api/settings/route.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/server/runtime.ts apps/web/src/instrumentation.ts apps/web/src/app/api apps/web/src/app/settings
git commit -m "refactor: remove feedback review scheduler"
```

### Task 5: Remove like/dislike from management and extension UI

**Files:**
- Modify: `apps/web/src/app/cards/card-explorer.tsx`
- Modify: `apps/web/src/app/cards/card-explorer.test.ts`
- Modify: `apps/web/src/app/semantic-icon.tsx`
- Modify: `apps/web/src/app/icon.test.ts`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/src/api.ts`
- Modify: `apps/extension/src/icon.tsx`
- Modify: `apps/extension/src/icon.test.ts`

**Interfaces:**
- Consumes: favorite-only card/feedback contracts from Task 1.
- Produces: favorite-only card controls and API calls.
- Removes: liked/disliked filters, buttons, state checks, and semantic icon names/imports.

- [ ] **Step 1: Update UI source tests first**

Change management tests to expect only `all|favorites` filters and favorite mutation. Assert both management and extension sources contain no `preference`, `like`, `dislike`, `liked`, `disliked`, `LikeOutlined`, or `DislikeOutlined`, while retaining the favorite icon, `aria-pressed`, and favorite endpoint call.

- [ ] **Step 2: Run UI/icon tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts src/app/icon.test.ts && pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: FAIL because like/dislike UI and icons remain.

- [ ] **Step 3: Remove management controls and filter branches**

Reduce `Filter` to `"all" | "favorites"`, reduce the card type to `favorite`, make the feedback helper accept `{ favorite: boolean }`, and remove both preference buttons.

- [ ] **Step 4: Remove extension controls and narrow API typing**

Remove preference buttons from popup cards. Change `feedback` calls and `api.feedback` to use shared `FeedbackPatch` rather than `Record<string, unknown>`.

- [ ] **Step 5: Remove unused semantic icons**

Delete like/dislike names, imports, and mappings from web and extension icon components and adjust icon tests.

- [ ] **Step 6: Run UI tests and both typechecks**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts src/app/icon.test.ts && pnpm --filter @browser-distill/extension test -- src/icon.test.ts && pnpm --filter @browser-distill/web typecheck && pnpm --filter @browser-distill/extension typecheck`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/app/cards apps/web/src/app/semantic-icon.tsx apps/web/src/app/icon.test.ts apps/extension
git commit -m "refactor: keep favorite-only card feedback"
```

### Task 6: Repository-wide cleanup and verification

**Files:**
- Modify as required by compiler/test evidence only: remaining consumers under `apps/` and `packages/`
- Modify: `README.md`
- Modify: `prototype.md`

**Interfaces:**
- Verifies all earlier interfaces and removes stale documentation/references.

- [ ] **Step 1: Search for obsolete production references**

Run:

```bash
rg -n "feedback_events|runReview|buildReviewPrompt|ReviewFeedback|autoReviewEnabled|reviewIntervalMinutes|preference.*like|preference.*dislike|LikeOutlined|DislikeOutlined" apps packages README.md prototype.md
```

Expected: no production references. Historical design/plan documents are intentionally excluded.

- [ ] **Step 2: Update product documentation**

Document that explicit per-page requirements update page-type preference Skills after knowledge distillation, root domains are retained as context, favorites remain, and likes/dislikes plus periodic feedback review no longer exist.

- [ ] **Step 3: Run format check and targeted formatting if needed**

Run: `pnpm format:check`

Expected: PASS. If only changed files fail, run Prettier on those exact files, then rerun the check.

- [ ] **Step 4: Run the complete test suite**

Run: `pnpm test`

Expected: PASS with zero failed tests.

- [ ] **Step 5: Run all typechecks**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 6: Run production builds**

Run: `pnpm build`

Expected: PASS for every workspace package/application.

- [ ] **Step 7: Inspect the final diff and database migration evidence**

Run:

```bash
git diff --check
git status --short
git diff --stat HEAD~5..HEAD
```

Confirm only scoped files changed, migration tests explicitly cover legacy data preservation, and no generated database or build artifact is staged.

- [ ] **Step 8: Commit final cleanup**

```bash
git add README.md prototype.md apps packages
git commit -m "docs: describe request-time preference learning"
```
