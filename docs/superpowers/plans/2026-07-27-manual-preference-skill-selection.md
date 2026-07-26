# Manual Preference Skill Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an empty-by-default manual preference Skill selector to the extension and ensure page distillation sees only explicitly selected Skills while preference review still sees the complete enabled library.

**Architecture:** Carry `selectedPreferenceSkillIds` through the shared page contract and snapshot metadata. Resolve selected IDs server-side for the page-distillation prompt, while supplying all enabled Skills plus selected-reference markers to the preference-review prompt. The extension fetches enabled Skill summaries, keeps selection only in component memory, and submits IDs through both transport paths.

**Tech Stack:** TypeScript, React 18, Zod, Next.js route handlers, SQLite/better-sqlite3, Vitest, Plasmo.

## Global Constraints

- No preference is automatically selected or persisted.
- Missing or empty selection means no preference Skills in the page-distillation prompt.
- Only enabled, existing selected Skills may enter the page-distillation prompt.
- Preference review runs only for a non-empty user requirement and may see all enabled Skills.
- Unknown, duplicate, deleted, and disabled IDs are ignored without failing distillation.
- Implement directly on `master`, as explicitly authorized by the user.

---

### Task 1: Shared request and prompt contracts

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/shared/src/contracts.test.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`

**Interfaces:**
- Produces: `PageInput.selectedPreferenceSkillIds: string[]`, defaulting to `[]`.
- Produces: `buildPreferenceReviewPrompt` input property `selectedSkillIds: string[]`.

- [ ] Add failing contract tests proving omission defaults to `[]`, valid IDs are retained, duplicates are removed, and malformed/oversized arrays are rejected.
- [ ] Run `pnpm --filter @browser-distill/shared test` and confirm the new assertions fail because the field is absent.
- [ ] Extend `pageInputSchema` with a bounded string-ID array, deduplication, and an empty default.
- [ ] Add a failing prompt test proving selected references are marked in preference review without changing the all-Skill catalog.
- [ ] Run the focused prompt test and confirm it fails because selected IDs are not represented.
- [ ] Extend the preference-review prompt input and render selected Skill IDs as contextual references subordinate to the trusted requirement.
- [ ] Run `pnpm --filter @browser-distill/shared test` and confirm it passes.
- [ ] Commit with `feat: add preference selection request contract`.

### Task 2: Explicit database filtering and service semantics

**Files:**
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/services.test.ts`

**Interfaces:**
- Consumes: `PageInput.selectedPreferenceSkillIds` and `buildPreferenceReviewPrompt({ selectedSkillIds })`.
- Produces: `DistillDatabase.activeSkillsByIds(ids: string[]): SkillPrompt[]`.

- [ ] Add failing repository tests for empty selection, request-order preservation, deduplication, and filtering missing/disabled Skills.
- [ ] Run `pnpm --filter @browser-distill/db test -- repository.test.ts` and confirm failure because `activeSkillsByIds` does not exist.
- [ ] Implement `activeSkillsByIds` using enabled active versions and explicit requested-ID order.
- [ ] Run the repository test and confirm it passes.
- [ ] Add failing service tests proving the page model sees only selected Skills, empty/omitted selection sees none, and preference review sees all enabled Skills with the selected IDs marked.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/services.test.ts` and confirm the prompt assertions fail under the current all-active behavior.
- [ ] Change `distillPage` to use `activeSkillsByIds` for `buildDistillPrompt`, retain `activeSkills()` for preference review, and pass `selectedSkillIds` to the review prompt.
- [ ] Run the focused web service test and confirm it passes.
- [ ] Commit with `feat: scope distillation preferences to manual selection`.

### Task 3: Progressive snapshot propagation

**Files:**
- Modify: `apps/extension/src/snapshot-upload.ts`
- Modify: `apps/extension/src/snapshot-upload.test.ts`
- Modify: `apps/web/src/server/document-sessions.ts`
- Modify: `apps/web/src/server/document-sessions.test.ts`

**Interfaces:**
- Consumes: extension `UploadOptions.selectedPreferenceSkillIds?: string[]`.
- Produces: capture metadata `selectedPreferenceSkillIds` and final distillation input property of the same name.

- [ ] Add a failing upload test proving selected IDs are copied into snapshot metadata and an empty list remains empty.
- [ ] Run the focused extension test and confirm the metadata assertion fails.
- [ ] Add the upload option and metadata serialization.
- [ ] Run the extension snapshot test and confirm it passes.
- [ ] Add a failing document-session test proving validated selected IDs reach `dependencies.distill`.
- [ ] Run the focused web session test and confirm failure because IDs are not materialized.
- [ ] Parse snapshot metadata defensively into a bounded deduplicated string array and pass it into the page input; include it in session detail for observability.
- [ ] Run the focused web session test and confirm it passes.
- [ ] Commit with `feat: propagate selected preferences through snapshots`.

### Task 4: Extension Skill API and manual selector

**Files:**
- Modify: `apps/extension/src/api.ts`
- Create: `apps/extension/src/preference-selection.ts`
- Create: `apps/extension/src/preference-selection.test.ts`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/style.css`

**Interfaces:**
- Produces: `api.skills()` returning selectable `{ id, name, enabled }` records.
- Produces: pure `selectablePreferenceSkills` and `togglePreferenceSkill` helpers used by the popup.
- Consumes: `uploadSnapshot(..., { selectedPreferenceSkillIds })` and direct `api.distill` page input.

- [ ] Add failing pure tests proving only enabled Skills are selectable, initial selection is empty, toggling adds/removes IDs, and stale IDs are removed when options refresh.
- [ ] Run `pnpm --filter @browser-distill/extension test -- src/preference-selection.test.ts` and confirm failure because the module is absent.
- [ ] Implement the small selection model and `api.skills()` response typing.
- [ ] Run the focused extension test and confirm it passes.
- [ ] Add the popup multi-select checklist labeled `偏好选项`, with loading, retry/error, clear, empty-state, and accessible checkbox behavior; keep state in memory only.
- [ ] Pass the selected ID array to both snapshot upload and direct fallback requests.
- [ ] Add CSS matching the existing popup design without introducing dependencies.
- [ ] Run extension tests and type checking.
- [ ] Commit with `feat: add manual preference selector to extension`.

### Task 5: Cross-package verification

**Files:**
- Modify only files required to fix regressions directly caused by Tasks 1–4.

**Interfaces:**
- Consumes all prior task outputs.
- Produces a verified repository state.

- [ ] Run `pnpm test` and fix only request-selection regressions, adding a failing regression test before each behavior fix.
- [ ] Run `pnpm typecheck` and resolve all introduced type errors.
- [ ] Run `pnpm build` and resolve all introduced production-build errors.
- [ ] Run `git diff --check` and inspect `git status --short` plus the final diff.
- [ ] Commit any verification-only fixes with `fix: complete preference selection integration`.
