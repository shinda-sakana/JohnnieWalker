# Warm UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the management application and browser extension around the approved adaptive warm design system while preserving all distillation behavior.

**Architecture:** Centralize visual rules in each surface's existing global stylesheet, then make focused semantic markup changes where the current structure cannot express the new hierarchy. The web application receives a responsive rail/workspace shell; the extension receives a compact warm-dark popup and side panel. Existing API, state, streaming, capture, and diff logic remain unchanged.

**Tech Stack:** Next.js, React, Plasmo, TypeScript, CSS, Vitest

## Global Constraints

- Follow `DESIGN.md` as the source of truth.
- Use one Terracotta accent and warm neutral scales; semantic success/error colors are state-only.
- Keep all existing workflows and data contracts intact.
- Fix visible mojibake in touched UI files.
- Meet keyboard focus, reduced-motion, touch-target, and responsive requirements.

---

### Task 1: Web application shell and tokens

**Files:**

- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**

- Consumes: existing Next.js route links and page children.
- Produces: `.app-shell`, `.app-rail`, `.app-content`, and shared semantic component tokens.

- [ ] Replace the header markup with a rail containing the product identity and six correctly encoded Chinese navigation labels.
- [ ] Add warm-light CSS variables, typography stacks, focus states, responsive rail collapse, and reduced-motion handling.
- [ ] Restyle existing panels, buttons, forms, tags, tables, Markdown, diff, timelines, trees, and empty/error states through their current class names.
- [ ] Run `pnpm --filter @browser-distill/web typecheck`; expect exit code 0.

### Task 2: Web information hierarchy

**Files:**

- Modify: `apps/web/src/app/page.tsx`
- Modify: `apps/web/src/app/cards/page.tsx`
- Modify: `apps/web/src/app/knowledge-skills/page.tsx`
- Modify: `apps/web/src/app/knowledge-skills/preview.tsx`
- Modify: `apps/web/src/app/read-sessions/page.tsx`
- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`
- Modify: `apps/web/src/app/skills/page.tsx`
- Modify: `apps/web/src/app/settings/page.tsx`

**Interfaces:**

- Consumes: the shared shell and existing server/client data.
- Produces: consistent `.page-heading`, `.eyebrow`, master-detail, toolbar, and metric structures.

- [ ] Normalize page headings to one title, short description, and optional action.
- [ ] Replace decorative equal-card summary patterns with ruled metric strips and asymmetric workspaces.
- [ ] Preserve all event handlers, SSE state, document navigation, CodeMirror, Markdown, version restore, and diff behavior.
- [ ] Run `pnpm --filter @browser-distill/web test`; expect all tests to pass.

### Task 3: Extension popup

**Files:**

- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/style.css`

**Interfaces:**

- Consumes: existing health, snapshot, distill, panel, and feedback functions.
- Produces: a compact warm-dark action surface with correctly encoded Chinese copy.

- [ ] Restructure the header, service state, requirement form, actions, errors, and result cards without altering handlers.
- [ ] Replace emoji feedback controls with accessible text or typographic symbols and `aria-label` attributes.
- [ ] Add warm-dark tokens, tactile actions, inline errors, controlled scrolling, and 44px touch targets.
- [ ] Run `pnpm --filter @browser-distill/extension typecheck`; expect exit code 0.

### Task 4: Extension side panel

**Files:**

- Modify: `apps/extension/src/sidepanel.tsx`
- Modify: `apps/extension/src/sidepanel.css`

**Interfaces:**

- Consumes: tab-aware skill refresh and session polling.
- Produces: a domain context header, session status, skill selector, segmented document/diff view, and readable output pane.

- [ ] Correct all visible Chinese copy and add semantic labels to controls.
- [ ] Restyle the status, selector, segmented control, Markdown view, and diff with warm-dark hierarchy.
- [ ] Keep tab switching, session polling, result refresh, and diff rendering unchanged.
- [ ] Run `pnpm --filter @browser-distill/extension test`; expect all tests to pass.

### Task 5: Integrated verification

**Files:**

- Verify: `apps/web/src/app/**`
- Verify: `apps/extension/**`

**Interfaces:**

- Consumes: Tasks 1–4.
- Produces: production-buildable web and extension packages.

- [ ] Run `pnpm --filter @browser-distill/web test` and `pnpm --filter @browser-distill/web typecheck`; expect exit code 0.
- [ ] Run `pnpm --filter @browser-distill/extension test` and `pnpm --filter @browser-distill/extension typecheck`; expect exit code 0.
- [ ] Run `pnpm --filter @browser-distill/web build` and `pnpm --filter @browser-distill/extension build`; expect both builds to complete.
- [ ] Inspect the final diff for accidental business-logic changes, mojibake, formatting problems, and untracked visual-companion state.
