# Skill Package Browser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Browse every Markdown file in a knowledge Skill package through a tree, rendered preview, read-only CodeMirror source, and clickable internal references.

**Architecture:** Server normalization converts all supported distill reference syntaxes to one fenced representation. Pure client helpers build the file tree and transform/resolve internal references. The existing explorer owns Skill, version, file, display mode, and directory expansion state.

**Tech Stack:** React, TypeScript, react-markdown, CodeMirror 6, Vitest, Next.js.

## Global Constraints

- Preserve version Diff, restore, source URL, and Skill/version selection behavior.
- Only safe relative Markdown paths can trigger internal navigation.
- CodeMirror is read-only and mounts only in source mode.
- Missing references render a disabled state rather than failing the page.

---

### Task 1: Reference compatibility

**Files:** Modify `apps/web/src/server/skill-documents.ts` and its test.

- [ ] Add a failing test for `> distill:ref references/related-documents.md`, expansion, traversal rejection, and preservation of explanatory blockquotes.
- [ ] Run the focused test and confirm failure.
- [ ] Add the strict whole-line normalization rule and re-run the test.

### Task 2: File tree and reference helpers

**Files:** Create `apps/web/src/app/knowledge-skills/skill-browser.ts` and `.test.ts`.

- [ ] Add failing tests for tree ordering, nested paths, fallback selection, ancestor paths, fenced reference transformation, and safe internal Markdown link classification.
- [ ] Run the focused test and confirm failure.
- [ ] Implement pure helpers and re-run the test.

### Task 3: Package explorer UI

**Files:** Modify `apps/web/src/app/knowledge-skills/preview.tsx`, `apps/web/src/app/globals.css`, `apps/web/package.json`, and `pnpm-lock.yaml`.

- [ ] Install `@uiw/react-codemirror` and `@codemirror/lang-markdown`.
- [ ] Replace whole-document preview/source with a collapsible file tree and selected-document preview/source.
- [ ] Render distill references as clickable cards, route safe relative Markdown links internally, and preserve Diff mode.
- [ ] Add responsive styles and run focused tests plus Web typecheck.

### Task 4: Full verification

- [ ] Run format, format check, all tests, typecheck, and production build.
- [ ] Restore Next-generated files, commit implementation, restart Web dev service, and probe health.
