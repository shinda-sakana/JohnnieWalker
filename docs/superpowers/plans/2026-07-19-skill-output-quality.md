# Skill Output Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce evidence-grounded, user-aligned, dense but complete knowledge Skills through candidate generation followed by conditional editorial review.

**Architecture:** Shared prompt builders define the merge and quality contracts. The model gateway generates a schema-valid candidate, reviews create/update candidates with a second schema-valid call, and safely falls back to the candidate when review fails. Existing service validation remains the final structural gate.

**Tech Stack:** TypeScript, Vercel AI SDK, Zod, Vitest, Markdown Skill files.

## Global Constraints

- User requirements have priority but cannot introduce unsupported facts.
- Preserve valuable existing knowledge and integrate rather than append new content.
- Keep `SKILL.md` concise and progressively disclose details through one-level `references/*.md` files.
- Review only create/update candidates; unchanged-only results use one model phase.
- A review failure must not discard a valid candidate.

---

### Task 1: Quality prompt contracts

**Files:**

- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`

**Interfaces:**

- Produces: enhanced `buildDistillPrompt(...)` and new `buildSkillQualityReviewPrompt(sourcePrompt, candidate)`.

- [ ] Add failing tests asserting explicit user-requirement coverage, preserve/merge workflow, evidence-only facts, progressive disclosure, complete file sets, and the review checklist.
- [ ] Run `pnpm --filter @browser-distill/shared test -- src/prompt.test.ts` and confirm the new assertions fail.
- [ ] Implement the minimal quality contract and review prompt builder.
- [ ] Re-run the focused tests and confirm they pass.

### Task 2: Conditional two-stage model gateway

**Files:**

- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**

- Consumes: `buildSkillQualityReviewPrompt` and `domainDistillResultSchema`.
- Produces: reviewed final result for create/update, candidate result for unchanged or review failure.

- [ ] Add failing tests for reviewed-result replacement, unchanged review bypass, review retry/fallback, and metadata normalization in both phases.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/model.test.ts` and confirm expected failures.
- [ ] Refactor JSON generation so candidate and review phases share validation while review errors are caught only after candidate validation.
- [ ] Re-run focused model and service tests and confirm they pass.

### Task 3: Verification and handoff

**Files:**

- Modify only files required by verification findings.

- [ ] Run `pnpm format` and `pnpm format:check`.
- [ ] Run `pnpm test`, `pnpm typecheck`, and `pnpm build`.
- [ ] Restore any Next-generated `next-env.d.ts` mutation, run `git diff --check`, and commit the implementation.
- [ ] Restart the Web development service so the new two-stage model gateway is loaded, then probe `/api/health`.
