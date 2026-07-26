# Domain Skill ID Retry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Validate model-produced update targets against the current domain's Knowledge Skill IDs and regenerate invalid structured output before database mutation.

**Architecture:** The service passes a request-scoped allowlist to `ModelGateway.distill`. The DeepSeek gateway wraps its existing structured parser with exact membership validation, allowing the existing two-attempt generator to provide corrective feedback; editorial failure retains the validated candidate fallback.

**Tech Stack:** TypeScript, Zod, AI SDK structured generation, Vitest.

## Global Constraints

- Validate every `update.skillId` before preparing database mutations.
- Never infer a target from a slug, rewrite an invalid update as create, or relax database domain isolation.
- Permit two total attempts for initial generation and two for editorial review.
- Fall back to the validated initial candidate only when editorial review exhausts retries.
- Diagnostics must exclude page and Skill body content.
- Implement directly on `master`, as already authorized.

---

### Task 1: Request-scoped model allowlist and retries

**Files:**
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/model.test.ts`

**Interfaces:**
- Produces: `ModelGateway.distill(prompt: string, constraints?: { allowedSkillIds: string[]; domain?: string }): Promise<DomainDistillResult>`.
- Produces: request-scoped validation that rejects any update target absent from `allowedSkillIds`.

- [ ] Add a failing model test where the initial response uses `promise-resolve-behavior`, the retry uses the allowed UUID, and the retry prompt contains both the invalid ID and allowed UUID.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/model.test.ts` and confirm the new test fails because constraints are ignored.
- [ ] Add a failing model test where both editorial attempts use invalid IDs and verify the valid initial candidate is returned.
- [ ] Run the focused test and confirm the editorial result is currently accepted.
- [ ] Extend the gateway interface and build a request-scoped parser that first applies existing normalization/schema validation, then checks update IDs and throws a concise allowlist error.
- [ ] Apply that parser to both initial and editorial `generateJson` calls, preserving the existing editorial catch/fallback.
- [ ] Run the focused model tests and confirm they pass.
- [ ] Commit with `fix: retry invalid domain skill targets`.

### Task 2: Service propagation and defense-in-depth verification

**Files:**
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/services.test.ts`

**Interfaces:**
- Consumes: the constraints accepted by `ModelGateway.distill`.
- Produces: `allowedSkillIds` derived from the exact `existing` current-domain list and `domain` for diagnostics.

- [ ] Add a failing service test that captures the second `distill` argument and expects only normalized current-domain Knowledge Skill IDs.
- [ ] Run `pnpm --filter @browser-distill/web test -- src/server/services.test.ts` and confirm it fails because no constraints are passed.
- [ ] Pass `{ allowedSkillIds: existing.map(skill => skill.id), domain }` with the prompt.
- [ ] Keep the existing cross-domain database rejection test unchanged as defense in depth.
- [ ] Run focused model and service tests and confirm they pass.
- [ ] Run `pnpm test`, `pnpm typecheck`, `pnpm build`, and `git diff --check`.
- [ ] Commit any directly caused verification fix with `fix: complete domain skill target retry`.
