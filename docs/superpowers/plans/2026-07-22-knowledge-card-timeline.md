# Knowledge Card Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Display filtered knowledge cards in their original masonry layout under newest-first date-level timeline nodes.

**Architecture:** Add pure timeline helpers beside the existing CardExplorer, derive update time from card versions with a creation-time fallback, and wrap each date group's original masonry in one timeline node. Add scoped CSS for the date-level timeline without changing card layout, persistence, or API routes.

**Tech Stack:** React 19, TypeScript, CSS, Vitest

## Global Constraints

- Use the newest card-version timestamp as the update time.
- Fall back to card creation time for versionless legacy cards.
- Group in the browser's local timezone and sort newest first.
- Preserve all feedback, expansion, source, version, and SSE behavior.
- Do not add a database migration or endpoint.

---

### Task 1: Timeline data helpers

**Files:**
- Modify: `apps/web/src/app/cards/card-explorer.tsx`
- Test: `apps/web/src/app/cards/card-explorer.test.ts`

**Interfaces:**
- Produces: `latestCardUpdate(card)`, returning an epoch timestamp or `undefined`.
- Produces: `groupCardsByUpdate(cards, now)`, returning newest-first labeled date groups.

- [ ] **Step 1: Write failing tests**

Cover newest-version selection, creation fallback, invalid dates sorted last, local today/yesterday/older labels, newest-first ordering, and grouping after `filterCards()`.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts`

Expected: FAIL because timeline helpers do not exist.

- [ ] **Step 3: Implement pure helpers**

Parse ISO dates defensively, compare local calendar-day boundaries, sort a copy of the input, and build stable groups without mutating React state.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts`

Expected: all card explorer tests pass.

### Task 2: Render grouped timeline

**Files:**
- Modify: `apps/web/src/app/cards/page.tsx`
- Modify: `apps/web/src/app/cards/card-explorer.tsx`
- Test: `apps/web/src/app/cards/card-explorer.test.ts`

**Interfaces:**
- Consumes: helpers from Task 1.
- Produces: one timeline node per date group containing the original `knowledge-masonry` and one `article.knowledge-card` per card.

- [ ] **Step 1: Add a failing source-level rendering test**

Assert the component derives groups from filtered cards, renders one node per date group, places the original `knowledge-masonry` inside each group, and keeps feedback/expanded-history controls inside each card.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts`

Expected: FAIL because the component still renders `knowledge-masonry` directly.

- [ ] **Step 3: Implement timeline rendering**

Add `createdAt` to the client Card type and calculate groups with `useMemo`. Wrap each group's original masonry with semantic date-level timeline markup; do not add per-card timeline nodes.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts; pnpm --filter @browser-distill/web typecheck`

Expected: focused tests and typecheck pass.

### Task 3: Timeline styling and full verification

**Files:**
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: timeline class names from Task 2.
- Produces: desktop and narrow-screen timeline layout.

- [ ] **Step 1: Add scoped timeline CSS**

Create a fixed compact date rail, connecting line, one circular node per date group, and narrow-screen overrides that reduce the rail and gutter while retaining the original responsive masonry inside each group.

- [ ] **Step 2: Run complete verification**

Run:

```text
pnpm --filter @browser-distill/web test
pnpm --filter @browser-distill/web typecheck
pnpm --filter @browser-distill/web build
git diff --check
```

Expected: all tests, typecheck, production build, and whitespace validation pass.
