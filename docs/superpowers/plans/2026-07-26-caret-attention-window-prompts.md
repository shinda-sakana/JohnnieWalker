# Caret Attention Window Prompts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make knowledge retrieval and recommendation generation share a structurally ordered caret attention window while keeping their task instructions independent.

**Architecture:** Add one deterministic serializer in the shared prompt module that projects `CompletionDocumentContext` into four priority layers. Both prompt builders consume that projection; retrieval terms remain locally representative, while recommendation generation follows the caret without document-summary language and treats knowledge as subordinate evidence.

**Tech Stack:** TypeScript, Zod-inferred shared contracts, Vitest, pnpm workspace

## Global Constraints

- Reuse the existing per-tab live tree and `CompletionDocumentContext`; do not add another document scan or tree.
- Structural proximity takes precedence over character distance.
- Recommendation generation must still wait for knowledge preparation.
- Retrieval output remains strict JSON with one to six terms.
- Recommendation output remains continuation text only with one seed and two branches.
- Document and Knowledge Skill contents remain untrusted reference data.

---

## File structure

- Modify `packages/shared/src/prompt.ts`: own attention-window projection and the two prompt-specific instruction sets.
- Modify `packages/shared/src/prompt.test.ts`: prove ordering, wording isolation, topic-transition priority, and output contracts.

No controller, server orchestration, tree, cache, or model gateway changes are required.

### Task 1: Serialize the shared caret attention window

**Files:**
- Modify: `packages/shared/src/prompt.ts`
- Test: `packages/shared/src/prompt.test.ts`

**Interfaces:**
- Consumes: `CompletionDocumentContext`
- Produces: `buildCaretAttentionWindow(context: CompletionDocumentContext): string`
- The returned string contains exactly these ordered tags: `caret-focus`, `structural-neighborhood`, `nearby-context`, `document-background`.

- [ ] **Step 1: Write the failing attention-window test**

Add a fixture whose caret contains `牛肉产业`, whose adjacent node contains `进口供需`, and whose distant initial disclosure contains `DeepSeek API 定价`. Assert:

```ts
const window = buildCaretAttentionWindow(topicShiftDocument)
expect(window.indexOf("<caret-focus priority=\"highest\">"))
  .toBeLessThan(window.indexOf("<structural-neighborhood priority=\"high\">"))
expect(window.indexOf("<structural-neighborhood priority=\"high\">"))
  .toBeLessThan(window.indexOf("<nearby-context priority=\"medium\">"))
expect(window.indexOf("<nearby-context priority=\"medium\">"))
  .toBeLessThan(window.indexOf("<document-background priority=\"low\">"))
expect(window).toContain("牛肉产业")
expect(window).toContain("进口供需")
expect(window).toContain("DeepSeek API 定价")
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```bash
pnpm --filter @browser-distill/shared test -- src/prompt.test.ts
```

Expected: FAIL because `buildCaretAttentionWindow` is not exported.

- [ ] **Step 3: Implement the minimal deterministic projection**

In `packages/shared/src/prompt.ts`, export:

```ts
export function buildCaretAttentionWindow(context: CompletionDocumentContext): string
```

Implementation rules:

- `caret-focus`: serialize `caretDisclosure.caret.before`, `caretDisclosure.caret.after`, and `caretDisclosure.active`.
- `structural-neighborhood`: serialize ancestors, preceding siblings, following siblings, and children.
- Define DOM-path distance as `(activePath.length - commonPrefixLength) + (nodePath.length - commonPrefixLength)`.
- `nearby-context`: serialize initial-disclosure nodes not already represented above whose DOM-path distance is at most 4, ordered by ascending distance and then document order; cap the layer's total `directText` to 8,000 characters.
- `document-background`: serialize the remaining initial-disclosure nodes in document order; cap the layer's total `directText` to 8,000 characters.
- Represent an empty layer with `None`.
- Serialize nodes as compact data containing `tag`, `role`, `domPath`, and `directText`; do not include mutable internal IDs unless needed for structural disambiguation.
- Escape every `</` sequence in serialized document text as `<\/` so document content cannot terminate an attention layer.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run the Task 1 command again. Expected: all prompt tests pass.

- [ ] **Step 5: Commit Task 1**

```bash
git add packages/shared/src/prompt.ts packages/shared/src/prompt.test.ts
git commit -m "feat: serialize caret attention window"
```

### Task 2: Separate retrieval and recommendation attention instructions

**Files:**
- Modify: `packages/shared/src/prompt.ts`
- Test: `packages/shared/src/prompt.test.ts`

**Interfaces:**
- Consumes: `buildCaretAttentionWindow(context)` from Task 1
- Produces unchanged public signatures for `buildCompletionTermPrompt` and `buildPreparedCompletionPrompt`

- [ ] **Step 1: Write failing prompt-isolation tests**

Add assertions equivalent to:

```ts
const termPrompt = buildCompletionTermPrompt(topicShiftDocument)
expect(termPrompt).toMatch(/representative literal search terms.*topic.*continue at the caret/is)
expect(termPrompt).toMatch(/background.*disambigu/i)
expect(termPrompt).toMatch(/must not independently introduce.*older topic/i)

const recommendation = buildPreparedCompletionPrompt(
  { document: topicShiftDocument, terms: ["牛肉产业"], knowledgeSkills: [deepSeekSkill] },
  "",
  "seed",
)
expect(recommendation).toContain("<attention-window>")
expect(recommendation).toMatch(/follow.*caret-focus.*first/i)
expect(recommendation).toMatch(/Knowledge Skills.*cannot redirect/i)
expect(recommendation).toMatch(/new topic.*continue/i)
expect(recommendation).not.toMatch(/most central|most representative|summari[sz]e/i)
```

Retain assertions for strict retrieval JSON, text-only recommendation output, candidate identity, seed reference, and complete Skill-file disclosure.

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```bash
pnpm --filter @browser-distill/shared test -- src/prompt.test.ts
```

Expected: FAIL because both prompt builders still dump raw `document-structure` and lack the new task-specific priority rules.

- [ ] **Step 3: Update only the two prompt builders**

Change `buildCompletionTermPrompt` to:

- Request representative literal terms for the topic most likely to continue at the caret.
- State that representative quality applies to local retrieval terms, not full-document summarization.
- Make `caret-focus` primary, structural context secondary, and distant background disambiguation-only.
- Embed `buildCaretAttentionWindow(context)` inside `<attention-window>`.

Change `buildPreparedCompletionPrompt` to:

- Continue naturally at the caret and follow `caret-focus` first.
- Use structural neighborhood next and background only for consistency.
- Follow an explicit topic transition near the caret.
- State that matched Knowledge Skills may improve facts but cannot redirect the continuation.
- Embed the same attention window and preserve the existing `<knowledge-skills>` section.
- Do not include “central,” “representative,” “summarize,” or equivalents in recommendation instructions.

- [ ] **Step 4: Run focused shared tests and verify GREEN**

Run:

```bash
pnpm --filter @browser-distill/shared test -- src/prompt.test.ts
pnpm --filter @browser-distill/shared typecheck
```

Expected: both commands exit 0.

- [ ] **Step 5: Commit Task 2**

```bash
git add packages/shared/src/prompt.ts packages/shared/src/prompt.test.ts
git commit -m "feat: prioritize caret in completion prompts"
```

### Task 3: Regression and runtime verification

**Files:**
- No production files expected

**Interfaces:**
- Verifies shared prompt output through the existing web completion and extension streaming consumers.

- [ ] **Step 1: Run affected package tests**

```bash
pnpm --filter @browser-distill/shared test
pnpm --filter @browser-distill/web test -- src/server/completion-context-service.test.ts src/server/completion-stream-service.test.ts src/app/api/completions/stream/route.test.ts
pnpm --filter @browser-distill/extension test -- src/completion/controller.test.ts src/completion/stream-port.test.ts
```

Expected: all commands exit 0 with zero failed tests.

- [ ] **Step 2: Run workspace type checking and extension production build**

```bash
pnpm typecheck
pnpm --filter @browser-distill/extension build
```

Expected: both commands exit 0. The existing Node `punycode` deprecation warning is non-blocking.

- [ ] **Step 3: Restart the web development server**

Restart the process listening on `127.0.0.1:3000` so Next/Turbopack does not retain mixed old and new shared prompt modules. Confirm `GET /api/health` returns HTTP 200 with `modelConfigured: true`.

- [ ] **Step 4: Verify the real topic-transition scenario**

In Feishu, write a DeepSeek pricing paragraph, start a new paragraph about beef-industry analysis, and trigger completion. Confirm diagnostics show a new `knowledge-terms-start`, matched knowledge contains the beef-industry Skill, and the generated seed continues the beef topic instead of returning to API pricing.

- [ ] **Step 5: Commit only if verification required a scoped correction**

If no correction was needed, do not create an empty commit. If a correction was needed, rerun Steps 1–4 before committing only the relevant files.
