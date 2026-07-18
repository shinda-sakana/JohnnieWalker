# Progressive Document Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture stable DOM/Shadow DOM snapshots, persist them server-side, let an agent progressively explore their structure and content, and distill only after reading completes.

**Architecture:** A pure `@browser-distill/document-reader` package owns normalized snapshot, classification, semantic parsing, disclosure, search, and cursor logic. The extension captures and uploads one immutable snapshot; SQLite persists snapshot/session/event data; a server-side AI SDK `ToolLoopAgent` explores through bounded tools before invoking the existing distiller.

**Tech Stack:** TypeScript, pnpm workspace, Plasmo/Chrome MV3, Zod, better-sqlite3, Node zlib/crypto, AI SDK 7 `ToolLoopAgent`, Next.js route handlers, Vitest.

## Global Constraints

- Snapshot state becomes independent of the tab after upload completion.
- Support ordinary DOM, open Shadow DOM, captured post-hook closed roots, accessible frames, and explicit unavailable-boundary nodes.
- Do not request `<all_urls>` or `chrome.debugger`; do not scroll, trigger lazy loading, screenshot, OCR, or add embeddings.
- Default complete snapshot limit is 20 MB uncompressed normalized JSON.
- Outline limit is 40 regions/8,000 characters; inspection is 80 nodes/depth 3/12,000 characters; content read is 20,000 characters; child page is 30 items; agent limit is 20 tool calls.
- Page content is untrusted and may not redefine tools or instructions.
- Preserve `POST /api/distill` as a compatibility fallback.

---

### Task 1: Document Reader Contracts and Snapshot Core

**Files:**

- Create: `packages/document-reader/package.json`
- Create: `packages/document-reader/tsconfig.json`
- Create: `packages/document-reader/src/contracts.ts`
- Create: `packages/document-reader/src/snapshot/build.ts`
- Create: `packages/document-reader/src/snapshot/build.test.ts`
- Create: `packages/document-reader/src/index.ts`

**Interfaces:**

- Consumes: a serializable `CaptureDocument` tree produced by the extension.
- Produces: `buildSnapshot(input: CaptureDocument): SnapshotTree`, Zod schemas, and deterministic snapshot node IDs.

- [ ] **Step 1: Write failing snapshot tests**

Cover deterministic IDs, direct-text separation, safe attribute allowlisting, script/style/form-value exclusion, Shadow/frame boundary preservation, and serialization round-trip:

```ts
const snapshot = buildSnapshot(fixture)
expect(snapshot.root.children.map(node => node.role)).toContain("main")
expect(JSON.stringify(snapshot)).not.toContain("secret-input-value")
expect(buildSnapshot(fixture).root.children[0].id).toBe(snapshot.root.children[0].id)
```

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/document-reader test -- src/snapshot/build.test.ts`
Expected: FAIL because the package and `buildSnapshot` do not exist.

- [ ] **Step 3: Implement contracts and normalization**

Define these public shapes:

```ts
type Boundary =
  | { kind: "shadow"; mode: "open" | "closed-captured" | "closed-unavailable" }
  | {
      kind: "frame"
      status: "captured" | "cross-origin-unavailable" | "capture-error"
      source?: string
    }

type SnapshotNode = {
  id: string
  tag: string
  role?: string
  label?: string
  text?: string
  attributes: Record<string, string>
  boundary?: Boundary
  children: SnapshotNode[]
  stats: { childCount: number; textChars: number }
}

type SnapshotTree = {
  version: 1
  title: string
  url: string
  description?: string
  metadata: Record<string, unknown>
  classification?: PageClassification
  root: SnapshotNode
  stats: SnapshotStats
}
```

Use SHA-256 over normalized parent ID, tag/role identity, and sibling occurrence. Retain only `href`, `src`, `alt`, `title`, `role`, `aria-*`, `datetime`, `itemprop`, `content`, and safe media metadata.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm --filter @browser-distill/document-reader test && pnpm --filter @browser-distill/document-reader typecheck`
Expected: all snapshot tests and typecheck pass.

- [ ] **Step 5: Commit**

```powershell
git add packages/document-reader pnpm-lock.yaml
git commit -m "feat: add document snapshot core"
```

### Task 2: Website Classification and Semantic Parsers

**Files:**

- Create: `packages/document-reader/src/classifiers/index.ts`
- Create: `packages/document-reader/src/classifiers/signals.ts`
- Create: `packages/document-reader/src/classifiers/classifiers.test.ts`
- Create: `packages/document-reader/src/parsers/regions.ts`
- Create: `packages/document-reader/src/parsers/index.ts`
- Create: `packages/document-reader/src/parsers/parsers.test.ts`
- Create: `packages/document-reader/src/fixtures/pages.ts`
- Modify: `packages/document-reader/src/index.ts`

**Interfaces:**

- Consumes: normalized `SnapshotTree` without classification.
- Produces: `classifyPage(tree): PageClassification` and `parseRegions(tree, classification): SemanticDocument`.

- [ ] **Step 1: Write failing classifier/parser fixtures**

Create compact fixtures for article/news, docs/API, paper/wiki, forum/Q&A/social, video/audio/gallery, product/listing/reviews, repository/issue/PR/IDE/dashboard, search/job/real-estate/travel/course/SaaS/admin, and unknown pages. Assert the expected family and core regions such as `body`, `transcript`, `comments`, `specifications`, `results`, and fallback landmarks.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/document-reader test -- src/classifiers src/parsers`
Expected: FAIL because classifiers and parsers are absent.

- [ ] **Step 3: Implement scored classification**

Define `PageKind` as the enumerated categories in the design. Score JSON-LD/OpenGraph, landmarks, media/code/table density, repeated items, headings, and conservative token matches. Return:

```ts
type PageClassification = {
  kind: PageKind
  family:
    | "article"
    | "community"
    | "media"
    | "commerce"
    | "developer"
    | "information"
    | "application"
    | "generic"
  confidence: number
  signals: Array<{ name: string; weight: number; evidence: string }>
}
```

Use `generic` below a `0.55` confidence threshold.

- [ ] **Step 4: Implement parser registry**

Use a registry of focused parser functions that identify logical regions without deleting nodes. The fallback parser uses landmarks, heading hierarchy, text density, repeated siblings, and order. Store region node IDs rather than copying source text.

- [ ] **Step 5: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/document-reader test && pnpm --filter @browser-distill/document-reader typecheck`
Expected: all classification/parser tests pass.

```powershell
git add packages/document-reader
git commit -m "feat: classify and parse document regions"
```

### Task 3: Progressive Disclosure, Search, and Signed Cursors

**Files:**

- Create: `packages/document-reader/src/disclosure/reader.ts`
- Create: `packages/document-reader/src/disclosure/cursor.ts`
- Create: `packages/document-reader/src/disclosure/render.ts`
- Create: `packages/document-reader/src/disclosure/reader.test.ts`
- Create: `packages/document-reader/src/search/index.ts`
- Create: `packages/document-reader/src/search/index.test.ts`
- Modify: `packages/document-reader/src/index.ts`

**Interfaces:**

- Produces: `createDocumentReader(snapshot, options)`, `getOutline`, `inspectRegion`, `readContent`, `listChildren`, `searchSnapshot`, `getMetadata`, and `finishReading`.
- Cursor API: `encodeCursor(payload, secret)` and `decodeCursor(cursor, secret, expectedScope)`.

- [ ] **Step 1: Write failing budget and cursor tests**

Assert child and character folding creates `<distill-omitted>` with count/cursor, pagination resumes without duplication, cursors reject tampering/cross-snapshot/cross-operation reuse, search returns node IDs/snippets, and final context includes only disclosed nodes.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/document-reader test -- src/disclosure src/search`
Expected: FAIL because disclosure/search APIs do not exist.

- [ ] **Step 3: Implement bounded reader**

Use defaults copied from Global Constraints. Render compact XML-like views with escaped untrusted text. Keep an in-memory disclosure ledger of node IDs and returned character ranges. `finishReading` rejects undisclosed IDs and emits:

```ts
type DistillationContext = {
  title: string
  url: string
  classification: PageClassification
  evidence: Array<{ nodeId: string; role?: string; content: string }>
  inaccessible: Array<{ nodeId: string; reason: string }>
}
```

- [ ] **Step 4: Implement signed cursors and search**

Use HMAC-SHA256, base64url encoding, constant-time signature comparison, snapshot/operation binding, and validated offsets. Implement case-insensitive token search over labels/direct text with role filtering and deterministic ranking.

- [ ] **Step 5: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/document-reader test && pnpm --filter @browser-distill/document-reader typecheck`
Expected: all package tests pass.

```powershell
git add packages/document-reader
git commit -m "feat: add progressive snapshot disclosure"
```

### Task 4: Chrome Capture, Shadow Hook, and Snapshot Upload Client

**Files:**

- Create: `apps/extension/contents/shadow-hook.ts`
- Create: `apps/extension/src/document-capture.ts`
- Create: `apps/extension/src/document-capture.test.ts`
- Create: `apps/extension/src/snapshot-upload.ts`
- Create: `apps/extension/src/snapshot-upload.test.ts`
- Modify: `apps/extension/src/api.ts`
- Modify: `apps/extension/package.json`
- Modify: `apps/extension/popup.tsx`

**Interfaces:**

- Produces: `captureCurrentDocument(): Promise<CaptureDocument>` and `uploadSnapshot(capture, onProgress): Promise<{ snapshotId; sessionId }>`.
- Consumes the Task 1 contracts and Task 7 HTTP API.

- [ ] **Step 1: Write failing capture/upload tests**

Use DOM-compatible fixtures/mocks to verify nested open roots, captured closed-root registry messages, unavailable boundary nodes, same-origin frame capture, cross-origin placeholders, sensitive value exclusion, deterministic capture order, chunk retry, and idempotent completion.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/document-capture.test.ts src/snapshot-upload.test.ts`
Expected: FAIL because capture/upload modules do not exist.

- [ ] **Step 3: Implement early hook and capture**

Configure a Plasmo main-world content script at `document_start`. Wrap `attachShadow`, store closed roots in a page-world `WeakMap`, and expose snapshot-only traversal through a randomized `window.postMessage` request/response channel. Recursively capture ordinary children, open/captured roots, and accessible frames; generate explicit boundaries on exceptions.

- [ ] **Step 4: Implement chunk upload and popup integration**

Serialize normalized capture JSON, split into server-advertised chunks, SHA-256 hash it with Web Crypto, retry each failed chunk twice, finalize, open the native side panel, and publish `distill-session-started`. Retain `extractCurrentPage` only if session endpoints are unavailable.

- [ ] **Step 5: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/extension typecheck`
Expected: extension tests and typecheck pass.

```powershell
git add apps/extension packages/document-reader pnpm-lock.yaml
git commit -m "feat: capture and upload document snapshots"
```

### Task 5: Snapshot and Reading Session Persistence

**Files:**

- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`
- Modify: `packages/db/package.json`

**Interfaces:**

- Produces repository methods for upload chunks, finalized compressed snapshots, read sessions, events, progress, completion, failure, listing, and reruns.

- [ ] **Step 1: Write failing repository tests**

Assert idempotent chunk insertion, conflicting-chunk rejection, chunk/hash/size validation, brotli round-trip, 20 MB rejection, session state transitions, ordered events, immutable snapshots, and rerun creating a new session.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/db test -- src/repository.test.ts`
Expected: FAIL because snapshot tables and methods do not exist.

- [ ] **Step 3: Add schema and repository methods**

Create the four tables from the design with foreign keys and indexes. Use `brotliCompressSync`/`brotliDecompressSync`, SHA-256 verification, explicit status unions (`uploading`, `reading`, `distilling`, `succeeded`, `failed`), and transactions for finalization.

- [ ] **Step 4: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/db typecheck`
Expected: repository tests and typecheck pass.

```powershell
git add packages/db
git commit -m "feat: persist document read sessions"
```

### Task 6: AI SDK Document Explorer Agent

**Files:**

- Create: `apps/web/src/server/document-agent.ts`
- Create: `apps/web/src/server/document-agent.test.ts`
- Modify: `apps/web/src/server/model.ts`
- Modify: `apps/web/src/server/services.ts`
- Modify: `packages/shared/src/prompt.ts`
- Modify: `packages/shared/src/prompt.test.ts`

**Interfaces:**

- Produces: `runDocumentAgent(snapshot, callbacks): Promise<DistillationContext>`.
- Extends model gateway with a model factory suitable for `ToolLoopAgent`; final distillation accepts `DistillationContext` rather than a flat page body.

- [ ] **Step 1: Write failing agent tests**

With a deterministic fake model/tool-call sequence, assert an article reads body, video reads transcript, community page paginates comments only when useful, generic page inspects structure first, events persist, untrusted instructions are inert, and call-budget exhaustion finalizes disclosed evidence.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/document-agent.test.ts`
Expected: FAIL because the agent orchestration is absent.

- [ ] **Step 3: Implement ToolLoopAgent tools**

Follow installed AI SDK docs: `new ToolLoopAgent({ model, instructions, tools, stopWhen: isStepCount(20) })`; define tools with `tool({ inputSchema, execute })`. Bind one `createDocumentReader` and event callback per session. Tools expose exactly the seven operations in the design and validate all limits.

- [ ] **Step 4: Separate reading and distillation prompts**

Reading instructions require exploring high-value regions and calling `finish_reading`; final distillation prompt receives serialized evidence with node citations, personalization Skills, and domain Skill summaries. It must not imply the final context is the full live page.

- [ ] **Step 5: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/web test -- src/server/document-agent.test.ts src/server/model.test.ts src/server/services.test.ts && pnpm --filter @browser-distill/web typecheck`
Expected: agent/model/service tests and typecheck pass.

```powershell
git add apps/web/src/server packages/shared/src
git commit -m "feat: explore snapshots before distillation"
```

### Task 7: Snapshot APIs and Background Session Orchestration

**Files:**

- Create: `apps/web/src/app/api/document-snapshots/route.ts`
- Create: `apps/web/src/app/api/document-snapshots/[id]/chunks/[index]/route.ts`
- Create: `apps/web/src/app/api/document-snapshots/[id]/complete/route.ts`
- Create: `apps/web/src/app/api/distill-sessions/[id]/route.ts`
- Create: `apps/web/src/app/api/distill-sessions/[id]/rerun/route.ts`
- Create: `apps/web/src/server/document-sessions.ts`
- Create: `apps/web/src/server/document-sessions.test.ts`
- Modify: `apps/web/src/server/runtime.ts`
- Modify: `apps/web/src/app/api/_response.ts`

**Interfaces:**

- Implements the four design APIs plus `POST /api/distill-sessions/:id/rerun`.
- Produces a non-blocking session runner with recoverable persisted state.

- [ ] **Step 1: Write failing session/API tests**

Assert upload creation, idempotent chunk PUT, completion validation, immediate session ID response, asynchronous phase progression, failure categorization, polling result, and rerun against the immutable snapshot.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/server/document-sessions.test.ts`
Expected: FAIL because orchestration does not exist.

- [ ] **Step 3: Implement route validation and runner**

Validate identifiers, indices, chunk size, expected count/hash, and capture schema. After completion, queue the session with `setImmediate`, persist every phase before work, run document exploration, call final distillation, and persist cards/Skill changes. On startup, mark orphaned in-progress sessions failed with a recoverable reason rather than silently leaving them active.

- [ ] **Step 4: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/web test && pnpm --filter @browser-distill/web typecheck`
Expected: all Web tests and typecheck pass.

```powershell
git add apps/web/src/app/api apps/web/src/server
git commit -m "feat: add progressive distill sessions"
```

### Task 8: Side Panel Progress and Admin Diagnostics

**Files:**

- Modify: `apps/extension/src/sidepanel.tsx`
- Modify: `apps/extension/src/sidepanel.css`
- Modify: `apps/extension/src/api.ts`
- Create: `apps/web/src/app/read-sessions/page.tsx`
- Create: `apps/web/src/app/read-sessions/session-explorer.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/layout.tsx`
- Create: `apps/web/src/app/api/distill-sessions/route.ts`

**Interfaces:**

- Side panel consumes session polling and completion events.
- Admin explorer consumes session list/detail/rerun endpoints.

- [ ] **Step 1: Write failing view-model tests**

Extract pure status mapping functions and test capture/upload/analysis/read/distill/success/failure labels, progress percentages, polling stop rules, active-tab switching, and retained original-session association.

- [ ] **Step 2: Verify RED**

Run: `pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/web test`
Expected: new status/diagnostic expectations fail.

- [ ] **Step 3: Implement side-panel progress**

Show current phase, explored region label, budget/tool progress, recoverable error, and final red/green Skill diff. Poll only while active and stop on terminal state. Domain Skill browsing continues to follow the active tab independently.

- [ ] **Step 4: Implement diagnostics page**

Render classification signals, semantic outline, Shadow/frame availability, event timeline, per-event budget, final node selection, trimmed/inaccessible areas, safe structure JSON, and rerun. Use existing visual language and responsive styles.

- [ ] **Step 5: Verify GREEN and commit**

Run: `pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/extension typecheck && pnpm --filter @browser-distill/web test && pnpm --filter @browser-distill/web typecheck`
Expected: extension/Web tests and typechecks pass.

```powershell
git add apps/extension apps/web
git commit -m "feat: show progressive reading diagnostics"
```

### Task 9: End-to-End Verification and Documentation

**Files:**

- Modify: `README.md`
- Create: `apps/extension/fixtures/progressive-reader.html`
- Create: `apps/web/scripts/smoke-progressive-distill.ts`
- Modify: `package.json`

**Interfaces:**

- Produces reproducible local startup, extension reload, fixture, and smoke instructions.

- [ ] **Step 1: Add fixture and smoke script**

Fixture includes article content, open and post-hook closed roots, a large comment list, sensitive form input, and an inaccessible frame marker. Smoke script uploads a saved fixture snapshot, polls the session, and asserts cards plus at least one Skill decision.

- [ ] **Step 2: Run complete verification**

Run:

```powershell
pnpm format
pnpm typecheck
pnpm test
pnpm build
pnpm smoke:deepseek
pnpm smoke:progressive
git diff --check
```

Expected: all commands exit 0; no test failures; Web and Chrome MV3 extension builds complete; both real-model smokes succeed when `.env` contains `DEEPSEEK_API_KEY`.

- [ ] **Step 3: Manual Chrome fixture verification**

Reload `apps/extension/build/chrome-mv3-prod`, open the fixture through a local HTTP server, start distillation, refresh the fixture immediately after upload, and verify the side panel continues to success. Confirm diagnostics show Shadow boundaries, omitted comments, no sensitive input value, and the final explored nodes.

- [ ] **Step 4: Document and commit**

Document architecture, permissions, known closed-root/cross-origin/lazy-load limitations, session diagnostics, and exact startup/reload steps.

```powershell
git add README.md package.json apps/extension/fixtures apps/web/scripts
git commit -m "docs: verify progressive document reading"
```
