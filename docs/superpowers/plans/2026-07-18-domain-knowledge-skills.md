# Domain Knowledge Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add multi-skill domain knowledge, immutable snapshots and diffs, Markdown reference preview, and a tab-aware native Chrome side panel.

**Architecture:** SQLite owns metadata and immutable JSON file snapshots; a filesystem service materializes the current version. The model returns validated complete-file operations. Next.js APIs expose expanded Markdown and diffs to both the management UI and Side Panel.

**Tech Stack:** Existing TypeScript monorepo, AI SDK/DeepSeek, SQLite, tldts, react-markdown, remark-gfm, diff, Plasmo Chrome MV3.

## Global Constraints

- Multiple skills per registrable domain.
- Content-identical operations do not create versions.
- `distill:ref` paths cannot escape the skill root or form cycles.
- Starting distillation opens the native Chrome Side Panel.

---

### Task 1: Domain skill persistence and files

- [ ] Add failing tests for domain skill creation, versioning, no-change, restore, and safe reference expansion.
- [ ] Run focused tests and confirm missing behavior fails.
- [ ] Add schema migration, repository methods, hashing, snapshot materialization, reference expansion, and line diff.
- [ ] Run focused tests and typecheck.

### Task 2: LLM decisions and second-pass distillation

- [ ] Add failing service tests for multiple create/update/unchanged actions.
- [ ] Extend shared schemas/prompts and the model gateway's DeepSeek JSON contract.
- [ ] Apply validated operations after card generation and return changed skill versions.
- [ ] Run service tests, typecheck, and real smoke.

### Task 3: Management preview and APIs

- [ ] Add domain-skill list/detail/version/diff/restore endpoints.
- [ ] Build the React Markdown/GFM preview with source, preview, history, and red/green diff views.
- [ ] Validate path errors and restore behavior through tests and typecheck.

### Task 4: Native Side Panel and completion

- [ ] Add Chrome sidePanel permission, entry point, active-tab tracking, popup open behavior, and refresh messaging.
- [ ] Render domain skill selection, complete Markdown, and latest red/green diff.
- [ ] Update documentation and run all tests, type checks, builds, health check, and DeepSeek smoke.
- [ ] Commit the verified implementation.
