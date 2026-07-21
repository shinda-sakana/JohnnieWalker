# Non-empty Domain Skill Distillation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every successful webpage distillation create or update at least one knowledge Skill within the page's normalized root domain.

**Architecture:** Tighten the shared distillation schema and prompts so model output contains only mutations, then enforce the same invariant at the service boundary before database writes. Preserve the existing registrable-domain normalization and add explicit ownership validation for update targets.

**Tech Stack:** TypeScript, Zod, Vitest, Vercel AI SDK, better-sqlite3

## Global Constraints

- Subdomains share Skills under their normalized registrable root domain.
- Webpage distillation may output only `create` and `update`.
- A successful result contains at least one operation.
- Existing historical empty runs are not rewritten.
- Do not synthesize Skill contents outside the language model.

---

### Task 1: Tighten the shared model contract and prompts

**Files:**
- Modify: `packages/shared/src/contracts.ts`
- Modify: `packages/shared/src/prompt.ts`
- Test: `packages/shared/src/prompt.test.ts`
- Test: `packages/shared/src/contracts.test.ts`

**Interfaces:**
- Produces: `domainDistillResultSchema`, accepting a non-empty array of create/update operations only.
- Produces: `buildDistillPrompt()` and `buildSkillQualityReviewPrompt()` with the non-empty mutation rule.

- [ ] **Step 1: Write failing contract and prompt tests**

Add assertions that `{skillOperations: []}` and an `unchanged` operation fail parsing, while create/update pass. Assert the prompt says an unrelated durable source requires create, same-topic additions/corrections require update, and unchanged is forbidden.

- [ ] **Step 2: Run the focused tests and verify RED**

Run: `pnpm --filter @browser-distill/shared test -- src/contracts.test.ts src/prompt.test.ts`

Expected: FAIL because the current schema accepts empty/unchanged results and the prompt still advertises unchanged.

- [ ] **Step 3: Implement the minimal shared contract**

Change the distillation operation union to create/update only and apply `.min(1)` to `skillOperations`. Update both prompt builders so create/update selection is explicit and no-change output is invalid.

- [ ] **Step 4: Run shared tests and typecheck**

Run: `pnpm --filter @browser-distill/shared test; pnpm --filter @browser-distill/shared typecheck`

Expected: all shared tests and typecheck pass.

### Task 2: Enforce normalized-domain ownership at the service boundary

**Files:**
- Modify: `apps/web/src/server/services.ts`
- Test: `apps/web/src/server/services.test.ts`

**Interfaces:**
- Consumes: strict `DomainDistillResult` from Task 1.
- Produces: `distillPage()` that rejects update targets outside `normalizeDomain(page.url)` before applying operations.

- [ ] **Step 1: Write failing service tests**

Add one test proving subdomains of the same normalized root domain can update an existing Skill, and one proving an update targeting another root domain is rejected and no Skill mutation is committed.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/services.test.ts`

Expected: the cross-domain target test fails because the service currently forwards the update to the repository without an explicit ownership check.

- [ ] **Step 3: Add the ownership guard**

Before constructing an update mutation, load the target Skill by ID and require `target.domain === normalizeDomain(page.url)`. Throw a descriptive error containing both domains when the target is missing or belongs elsewhere.

- [ ] **Step 4: Run service tests**

Run: `pnpm --filter @browser-distill/web test -- src/server/services.test.ts`

Expected: all service tests pass.

### Task 3: Align gateway instructions and verify the complete flow

**Files:**
- Modify: `apps/web/src/server/model.ts`
- Test: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Consumes: strict shared schema.
- Produces: initial and editorial model instructions that expose only create/update shapes.

- [ ] **Step 1: Write a failing gateway instruction test**

Capture the initial and editorial prompts sent by `createDeepSeekGateway().distill()` and assert neither offers `unchanged`, both require at least one create/update operation, and an invalid empty response enters the existing corrected-JSON retry path.

- [ ] **Step 2: Run the gateway test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/model.test.ts`

Expected: FAIL because `distillOutputInstruction` still documents unchanged and normalization manufactures a no-change summary.

- [ ] **Step 3: Update gateway normalization and instructions**

Remove unchanged-specific normalization and output documentation. State the exact create and update shapes and the non-empty requirement so validation errors produce actionable retry feedback.

- [ ] **Step 4: Run all verification**

Run:

```text
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/db test
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/shared typecheck
pnpm --filter @browser-distill/db typecheck
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/web build
git diff --check
```

Expected: all tests, typechecks, production build, and whitespace validation pass.
