# Keyword Retrieval Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add model-generated keyword retrieval when no embedding model is configured and make retry waits self-waking.

**Architecture:** Keep vector retrieval unchanged behind an optional embedding capability. Add deterministic database keyword retrieval with the same candidate contract, then let the card worker choose the strategy and persist vectorless card mutations safely. Schedule the next retry inside the worker.

**Tech Stack:** TypeScript, Vitest, better-sqlite3, Vercel AI SDK, Next.js

## Global Constraints

- Never treat a chat model as an embedding model.
- Keyword retrieval searches all current knowledge Skills without domain restriction.
- Existing provenance and candidate-authority checks remain mandatory.
- Execute inline in the current workspace; do not use subagents.

---

### Task 1: Keyword retrieval primitives

**Files:**

- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/repository.test.ts`

**Interfaces:**

- Produces: `findCardsByKeywords(terms, options)` and `findKnowledgeByKeywords(terms, options)` returning reconciliation-compatible candidates.

- [ ] Write failing repository tests for ranked, cross-domain, current-version-only keyword matches.
- [ ] Run `pnpm --filter @browser-distill/db test` and confirm the missing methods fail.
- [ ] Implement normalized token coverage scoring, top-K limiting, and exclusions.
- [ ] Run the DB tests and typecheck.

### Task 2: Model query generation and worker fallback

**Files:**

- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/services.ts`
- Modify: `apps/web/src/server/card-worker.ts`
- Modify: `packages/db/src/index.ts`
- Test: `apps/web/src/server/model.test.ts`
- Test: `apps/web/src/server/card-worker.test.ts`

**Interfaces:**

- Produces: optional `embeddingModel`, optional `embedMany`, and `retrievalTerms(text): Promise<string[]>`.
- Consumes: Task 1 keyword retrieval methods.

- [ ] Write failing tests proving configured embeddings use vectors and missing embeddings use generated terms.
- [ ] Run focused tests and confirm failures identify the absent fallback.
- [ ] Implement structured retrieval-term generation and strategy selection.
- [ ] Permit create/revise mutations without an embedding and skip vector indexing for them.
- [ ] Run focused tests until green.

### Task 3: Retry scheduling

**Files:**

- Modify: `packages/db/src/index.ts`
- Modify: `apps/web/src/server/card-worker.ts`
- Test: `apps/web/src/server/card-worker.test.ts`

**Interfaces:**

- Produces: `nextKnowledgeSkillAttemptAt()` and a single replaceable worker wake timer.

- [ ] Write failing fake-timer tests for automatic wake and stop cleanup.
- [ ] Run the focused test and confirm retry_wait remains idle before implementation.
- [ ] Schedule the earliest retry after each drain and cancel the timer on immediate wake or stop.
- [ ] Run worker tests until green.

### Task 4: Verification and recovery

**Files:**

- Modify: `.env.example`

- [ ] Document that embedding configuration is optional and omission enables keyword fallback.
- [ ] Run DB and Web full tests and typechecks.
- [ ] Run the production Web build.
- [ ] Restart the runtime and verify the persisted retry queue drains without re-distilling Skills.
