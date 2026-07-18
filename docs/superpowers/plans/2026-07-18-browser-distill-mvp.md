# Browser Distill MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a runnable Chrome extension and local Next.js application that distill webpages with DeepSeek, persist knowledge cards and feedback, and evolve versioned personalization skills manually or on a schedule.

**Architecture:** A pnpm workspace contains a Plasmo extension, a Next.js local web/API process, and focused shared/database packages. Route handlers call testable services backed by SQLite; an injected model gateway uses AI SDK structured generation in production and deterministic fakes in tests.

**Tech Stack:** pnpm workspaces, TypeScript, Next.js, React, Plasmo, AI SDK, `@ai-sdk/openai`, Drizzle ORM, better-sqlite3, Zod, Vitest.

## Global Constraints

- Single local user with no authentication or cloud synchronization.
- The web service binds to loopback and reads `DEEPSEEK_API_KEY` only on the server.
- Automatic personalization review is enabled by default with a 60-minute configurable interval; manual review is also supported.
- Chrome is the only browser required for the MVP.
- Model outputs and every API boundary use shared Zod validation.

---

### Task 1: Workspace and shared contracts

**Files:** Create root workspace/config files and `packages/shared/src/{contracts,prompt,index}.ts`; test `packages/shared/src/contracts.test.ts` and `prompt.test.ts`.

**Interfaces:** Produces `PageInput`, `KnowledgeCard`, API schemas, feedback enums, and `buildDistillPrompt`/`buildReviewPrompt` for every later task.

- [ ] Write contract and prompt tests that import the intended exports and assert invalid empty pages are rejected, valid cards parse, enabled skills appear in distillation prompts, and feedback appears in review prompts.
- [ ] Run `pnpm --filter @browser-distill/shared test` and confirm it fails because the package and exports do not exist.
- [ ] Add the pnpm workspace, strict TypeScript/Vitest configuration, Zod schemas, prompt builders, and package exports.
- [ ] Re-run the shared tests and typecheck, expecting zero failures.
- [ ] Commit with `feat: initialize workspace and shared contracts`.

### Task 2: SQLite persistence

**Files:** Create `packages/db/src/{schema,client,repository,index}.ts` and `repository.test.ts`.

**Interfaces:** Produces `createDatabase(path)`, `DistillRepository`, `FeedbackRepository`, `SkillRepository`, `ReviewRepository`, and `SettingsRepository` with typed records defined by shared schemas.

- [ ] Write repository tests against an in-memory database for job/card persistence, mutually exclusive like/dislike state, favorites, default settings, versioned skills, and review claiming.
- [ ] Run the database tests and confirm missing exports fail.
- [ ] Implement the schema and repositories with transactions and SQLite foreign keys enabled.
- [ ] Re-run database tests and package typecheck, expecting zero failures.
- [ ] Commit with `feat: add local sqlite persistence`.

### Task 3: Distillation and review services

**Files:** Create `apps/web/src/server/{model,distill-service,review-service,scheduler}.ts` and colocated tests.

**Interfaces:** Consumes shared prompts/schemas and database repositories. Produces `distillPage(input)`, `runReview(trigger)`, `startScheduler()`, and a `ModelGateway` interface; the AI SDK adapter returns schema-validated structured data.

- [ ] Write tests using a deterministic model fake for successful distillation, invalid/failed models, no-feedback review skipping, skill-version creation, and scheduler deduplication.
- [ ] Run focused tests and confirm they fail because services are absent.
- [ ] Install `ai` first, inspect its bundled structured-output docs/source, then add the OpenAI-compatible provider and implement the smallest supported DeepSeek gateway.
- [ ] Implement services and scheduler guards, then re-run focused and workspace tests.
- [ ] Commit with `feat: add ai distillation and personalization reviews`.

### Task 4: Next.js API and management UI

**Files:** Create `apps/web` configuration, `src/app/api/**/route.ts`, `src/app/{page,cards/page,skills/page,settings/page}.tsx`, UI components, server bootstrap, styles, and API tests.

**Interfaces:** HTTP endpoints: `GET /api/health`, `POST /api/distill`, `PATCH /api/cards/:id/feedback`, `GET /api/cards`, `GET/PATCH /api/skills`, `POST /api/reviews`, and `GET/PATCH /api/settings`.

- [ ] Write Route Handler tests for validation, distillation, feedback, skill review, and settings changes.
- [ ] Run focused tests and confirm missing routes fail.
- [ ] Implement local server composition, route handlers, CORS behavior, dashboard pages, cards filters, skill/version controls, and scheduler startup.
- [ ] Run web tests, typecheck, and production build, expecting success.
- [ ] Commit with `feat: add local dashboard and api`.

### Task 5: Plasmo extension

**Files:** Create `apps/extension/{package.json,tsconfig.json,popup.tsx,options.tsx,contents/extract.ts,src/{api,extract,types}.ts}` and extraction/API tests.

**Interfaces:** Content messaging returns a validated page snapshot; the popup calls the documented local API and updates feedback using shared contract shapes.

- [ ] Write extraction tests for removing script/style/navigation noise and rejecting empty pages; write API client tests for unreachable and error responses.
- [ ] Run extension tests and confirm missing modules fail.
- [ ] Implement extraction, popup progress/error/card states, feedback toggles, backend health, and management-page navigation.
- [ ] Run extension tests, typecheck, and Plasmo build, expecting success.
- [ ] Commit with `feat: add chrome distillation extension`.

### Task 6: Integration and operator documentation

**Files:** Modify root scripts and `.gitignore`; create `.env.example`, `README.md`, and optional real-model smoke script.

**Interfaces:** Produces documented `pnpm dev`, `pnpm test`, `pnpm typecheck`, `pnpm build`, database location, unpacked-extension path, and `pnpm smoke:deepseek` commands.

- [ ] Add a smoke test that submits a small page through the same model gateway and validates at least one returned card; keep it opt-in.
- [ ] Document installation, local startup, Chrome loading, feedback, manual/automatic review, data location, troubleshooting, and security boundaries.
- [ ] Run the full test suite, typecheck, and build from a clean command invocation; inspect outputs for failures or warnings.
- [ ] Re-read the design acceptance criteria and verify each implemented path, recording any environment-only manual step honestly.
- [ ] Commit with `docs: add mvp setup and verification guide`.
