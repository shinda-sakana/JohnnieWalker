# User-Directed Writing Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the knowledge side panel with a persistent, agentic writing workspace that can generate editable articles from a user requirement and safely insert completed text at an exact remembered caret.

**Architecture:** Add a dedicated persisted writing-task domain and server-owned task runner. The runner lets a writing research agent progressively search and read the complete local Skill catalog before streaming plain text. The extension continuously bookmarks the last valid caret in a per-document registry, freezes it when a task starts, and permits insertion only while the exact node, editor, document, text snapshot, and offset remain unchanged.

**Tech Stack:** TypeScript, React, Plasmo Chrome extension APIs, Next.js App Router, Vitest, SQLite via `better-sqlite3`, Vercel AI SDK, existing live DOM tree and editor adapters.

## Global Constraints

- Real-time completion remains available, defaults to disabled, and is controlled by a persistent toggle at the top of the writing side panel.
- Starting distillation never opens the side panel; only **Write article** opens it.
- Remove all current-Skill, document, diff, domain, and distillation-session features from the side panel.
- Capture the caret continuously before popup/side-panel blur; freeze and validate it only when **Start generating** is clicked.
- A frozen anchor is valid only while the same text-node instance, editor-root instance, document token, complete text snapshot, and character offset remain valid.
- Never relocate an invalid anchor by DOM path, clamp its offset, or fall back to the node end.
- Insert plain text with paragraph newlines; completed user-edited text is authoritative.
- Allow at most three concurrently active writing tasks per browser tab.
- Persist tasks indefinitely until explicit deletion or **Clear all data**.
- Group side-panel history by normalized page URL; expose global history in the management UI.
- Research across every local Skill using progressive agent tools; do not use a separate one-shot keyword-generation stage and do not inject every Skill's full files initially.
- Bound research to eight total tool calls and five fully loaded Skills.
- Stream the draft read-only; make it editable and insertable only after terminal completion.
- Preserve incomplete drafts on failure/cancellation but never allow them to be inserted.

---

## File Map

### Shared protocol and prompts

- Create `packages/shared/src/writing.ts` — schemas and public types for tasks, events, requests, anchor descriptors, research traces, and stream envelopes.
- Create `packages/shared/src/writing.test.ts` — protocol validation and event encoding tests.
- Create `packages/shared/src/writing-prompt.ts` — research and final-writing prompt builders.
- Create `packages/shared/src/writing-prompt.test.ts` — trust hierarchy, attention order, plain-text and adaptive-length assertions.
- Modify `packages/shared/src/index.ts` — export writing APIs.

### Persistence and server execution

- Modify `packages/db/src/index.ts` — writing tables, types, CRUD, attempt/event persistence, recovery, URL/global queries, and clear-data integration.
- Modify `packages/db/src/repository.test.ts` — migration, CRUD, recovery, cascade, and reset tests.
- Create `apps/web/src/server/writing-research.ts` — progressive Skill toolbox and bounded research agent orchestration.
- Create `apps/web/src/server/writing-research.test.ts` — multi-step search/read/finish and limits.
- Create `apps/web/src/server/writing-model.ts` — model-backed research loop and plain-text stream adapter.
- Create `apps/web/src/server/writing-model.test.ts` — tool exposure, streaming, abort, and prompt tests.
- Create `apps/web/src/server/writing-events.ts` — stable task event hub for SSE subscribers.
- Create `apps/web/src/server/writing-task-service.ts` — task lifecycle, concurrency, persistence, retry/cancel/delete, and background execution.
- Create `apps/web/src/server/writing-task-service.test.ts` — lifecycle and concurrency tests.
- Modify `apps/web/src/server/runtime.ts` — construct and shut down the writing service without coupling it to card workers.

### Server APIs and management UI

- Create `apps/web/src/app/api/writing-tasks/route.ts` — create and query tasks.
- Create `apps/web/src/app/api/writing-tasks/[id]/route.ts` — detail, edited-text update, and delete.
- Create `apps/web/src/app/api/writing-tasks/[id]/events/route.ts` — SSE replay and live events.
- Create `apps/web/src/app/api/writing-tasks/[id]/cancel/route.ts` — cancellation.
- Create `apps/web/src/app/api/writing-tasks/[id]/retry/route.ts` — retry.
- Create route tests beside each route.
- Create `apps/web/src/app/writing-history/page.tsx` and `writing-history.tsx` — global history UI.
- Create `apps/web/src/app/writing-history/writing-history.test.tsx` — filtering and actions.
- Modify `apps/web/src/app/layout.tsx` — add Writing History navigation.
- Modify `apps/web/src/app/settings/data-reset.tsx`, `apps/web/src/app/settings/data-reset.test.ts`, and `apps/web/src/app/api/settings/clear/route.ts` — include writing history in reset behavior and copy.
- Modify `apps/web/src/app/globals.css` — history layout styles.

### Extension anchors, messaging, and UI

- Create `apps/extension/src/writing/anchor-registry.ts` — continuous bookmark, freeze, validate, consume, and insertion primitives.
- Create `apps/extension/src/writing/anchor-registry.test.ts` — blur, mutation, React replacement, unrelated edit, insertion, and duplicate-insert tests.
- Create `apps/extension/src/writing/messages.ts` — typed capture/check/insert content-script messages.
- Create `apps/extension/src/writing/task-client.ts` — REST/SSE client for writing tasks.
- Create `apps/extension/src/writing/task-client.test.ts` — request and stream parsing tests.
- Create `apps/extension/src/writing/settings.ts` — completion-toggle storage and change propagation.
- Create `apps/extension/src/writing/settings.test.ts` — default-off and persistence tests.
- Modify `apps/extension/src/contents/editor-suggestions.ts` — keep live tree/editor detection active while completion is off; own the anchor registry and writing message handler.
- Modify `apps/extension/src/background.ts` — route writing messages and completion-setting broadcasts safely by tab/frame.
- Rewrite `apps/extension/src/sidepanel.tsx` and `apps/extension/src/sidepanel.css` — writing composer and task stream.
- Create `apps/extension/src/sidepanel-model.ts` and `sidepanel-model.test.ts` — pure UI-state transitions and action eligibility.
- Modify `apps/extension/popup.tsx`, `apps/extension/style.css`, `apps/extension/src/icon.tsx`, and affected tests — new popup behavior and labels.

---

### Task 1: Shared Writing Contracts and Prompt Boundaries

**Files:**
- Create: `packages/shared/src/writing.ts`
- Create: `packages/shared/src/writing.test.ts`
- Create: `packages/shared/src/writing-prompt.ts`
- Create: `packages/shared/src/writing-prompt.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces: `writingTaskSchema`, `writingTaskEventSchema`, `writingTaskCreateSchema`, `writingTaskStreamEnvelopeSchema`, `encodeWritingTaskEvent`, `createWritingTaskEventDecoder`, `buildWritingResearchPrompt`, and `buildWritingGenerationPrompt`.
- Consumes: existing `completionDocumentContextSchema` and caret-attention serialization from `packages/shared/src/prompt.ts`.

- [ ] **Step 1: Write failing contract tests**

```ts
it("accepts a persisted writing task with research sources and editable terminal text", () => {
  expect(writingTaskSchema.parse({
    id: "task-1", pageUrl: "https://example.com/doc", normalizedPageUrl: "https://example.com/doc",
    pageTitle: "Doc", originatingTabId: 7, requirement: "写一段风险分析", status: "completed",
    anchor: { anchorId: "a1", hashId: "h1", offset: 3, documentToken: "d1", capturedAt: 10 },
    documentContext, research: { calls: [], sources: [] }, draft: "草稿", editedText: "编辑稿",
    createdAt: 10, updatedAt: 20, completedAt: 20,
  }).editedText).toBe("编辑稿")
})

it("rejects insertion eligibility for non-terminal task states", () => {
  expect(() => writingTaskSchema.parse({ ...task, status: "generating", insertable: true })).toThrow()
})
```

- [ ] **Step 2: Run the shared tests and verify the new imports fail**

Run: `pnpm --filter @browser-distill/shared test -- writing.test.ts writing-prompt.test.ts`

Expected: FAIL because the writing modules and exports do not exist.

- [ ] **Step 3: Implement exact shared types and schemas**

```ts
export const writingTaskStatusSchema = z.enum([
  "preparing", "researching", "generating", "completed", "failed", "cancelled",
])
export const writingAnchorDescriptorSchema = z.object({
  anchorId: z.string().min(1), hashId: z.string().min(1), offset: z.number().int().nonnegative(),
  documentToken: z.string().min(1), capturedAt: z.number().int().nonnegative(),
}).strict()
export const writingResearchCallSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("search"), query: z.string(), matches: z.array(z.object({ skillId: z.string(), name: z.string(), snippets: z.array(z.string()) })) }),
  z.object({ type: z.literal("read"), skillId: z.string(), versionId: z.string(), files: z.array(z.string()) }),
  z.object({ type: z.literal("finish"), reason: z.string().min(1) }),
])
```

Define task events for `status`, `research-call`, `draft-append`, `completed`, and `failed`. The NDJSON envelope must include `taskId`, monotonically increasing `sequence`, and the event.

- [ ] **Step 4: Implement prompt builders and trust ordering**

`buildWritingResearchPrompt` must label the requirement as trusted, serialize the caret attention window, include only Skill catalog metadata, describe the three tools, and state the 8-call/5-read limits. `buildWritingGenerationPrompt` must include only fully loaded Skill files, require plain text, forbid fixed length targets, and require the model to infer useful length from requirement and structure.

- [ ] **Step 5: Run shared tests and typecheck**

Run: `pnpm --filter @browser-distill/shared test && pnpm --filter @browser-distill/shared typecheck`

Expected: all shared tests and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/writing.ts packages/shared/src/writing.test.ts packages/shared/src/writing-prompt.ts packages/shared/src/writing-prompt.test.ts packages/shared/src/index.ts
git commit -m "feat: define writing task protocol"
```

### Task 2: Persist Writing Tasks, Attempts, Events, and Sources

**Files:**
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/src/repository.test.ts`

**Interfaces:**
- Consumes: shared writing task/status/research types from Task 1.
- Produces: `createWritingTask`, `getWritingTask`, `listWritingTasks`, `countActiveWritingTasksForTab`, `updateWritingTask`, `appendWritingTaskEvent`, `listWritingTaskEvents`, `deleteWritingTask`, `clearWritingTasks`, and `failInterruptedWritingTasks`.

- [ ] **Step 1: Write failing repository tests**

```ts
it("persists URL-scoped writing history and cascades task details", () => {
  const task = db.createWritingTask(input)
  db.appendWritingTaskEvent(task.id, { sequence: 1, event: { type: "draft-append", text: "正文" } })
  db.updateWritingTask(task.id, { status: "completed", draft: "正文", editedText: "修改后" })
  expect(db.listWritingTasks({ normalizedPageUrl: input.normalizedPageUrl })[0].editedText).toBe("修改后")
  db.deleteWritingTask(task.id)
  expect(db.listWritingTaskEvents(task.id)).toEqual([])
})

it("marks interrupted tasks failed on recovery and clears them with business data", () => {
  const task = db.createWritingTask(input)
  expect(db.failInterruptedWritingTasks()).toBe(1)
  expect(db.getWritingTask(task.id)?.status).toBe("failed")
  db.clearBusinessData()
  expect(db.listWritingTasks({})).toEqual([])
})
```

- [ ] **Step 2: Run the focused DB tests and verify failure**

Run: `pnpm --filter @browser-distill/db test -- repository.test.ts`

Expected: FAIL because writing tables and methods do not exist.

- [ ] **Step 3: Add normalized SQLite tables with cascading foreign keys**

```sql
CREATE TABLE IF NOT EXISTS writing_tasks (
  id TEXT PRIMARY KEY,
  page_url TEXT NOT NULL,
  normalized_page_url TEXT NOT NULL,
  page_title TEXT NOT NULL,
  originating_tab_id INTEGER NOT NULL,
  requirement TEXT NOT NULL,
  status TEXT NOT NULL,
  anchor_json TEXT NOT NULL,
  document_context_json TEXT NOT NULL,
  draft TEXT NOT NULL DEFAULT '',
  edited_text TEXT NOT NULL DEFAULT '',
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS writing_tasks_url_created
  ON writing_tasks(normalized_page_url, created_at DESC);
CREATE TABLE IF NOT EXISTS writing_task_attempts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  error TEXT,
  UNIQUE(task_id, attempt_number)
);
CREATE TABLE IF NOT EXISTS writing_task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  event_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(task_id, sequence)
);
CREATE TABLE IF NOT EXISTS writing_task_sources (
  task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  skill_version_id TEXT NOT NULL,
  files_json TEXT NOT NULL,
  PRIMARY KEY(task_id, skill_id, skill_version_id)
);
```

- [ ] **Step 4: Implement typed row mapping and transactional methods**

Use `writingTaskSchema.parse` at the repository boundary. Store the captured context and anchor as JSON, preserve every event, sort URL/global history by `created_at DESC`, and count only `preparing`, `researching`, and `generating` as active.

- [ ] **Step 5: Extend business-data reset and recovery**

Delete `writing_tasks` inside the existing clear transaction; cascading removes attempts, events, and sources. `failInterruptedWritingTasks()` must atomically change the three active states to `failed` with error `Writing service restarted before completion` while preserving drafts.

- [ ] **Step 6: Run DB tests and typecheck**

Run: `pnpm --filter @browser-distill/db test && pnpm --filter @browser-distill/db typecheck`

Expected: all DB tests and typecheck pass.

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/index.ts packages/db/src/repository.test.ts
git commit -m "feat: persist writing task history"
```

### Task 3: Progressive Skill Research Agent and Writing Model

**Files:**
- Create: `apps/web/src/server/writing-research.ts`
- Create: `apps/web/src/server/writing-research.test.ts`
- Create: `apps/web/src/server/writing-model.ts`
- Create: `apps/web/src/server/writing-model.test.ts`
- Modify: `apps/web/src/server/model.ts`

**Interfaces:**
- Consumes: `buildWritingResearchPrompt`, `buildWritingGenerationPrompt`, `DomainSkill[]`.
- Produces: `createWritingSkillToolbox`, `runWritingResearch`, and model gateway methods `researchWriting` and `streamWriting`.

- [ ] **Step 1: Write failing research-toolbox tests**

```ts
it("lets the agent refine searches and loads complete files only on read", async () => {
  const toolbox = createWritingSkillToolbox(skills)
  expect(toolbox.catalog()).toEqual([{ skillId: "s1", name: "昵称梗", summary: "网络昵称", versionId: "v1", files: ["SKILL.md", "references/names.md"] }])
  expect(toolbox.search("尼古喵喵")[0].snippets.join(" ")).toContain("尼古喵喵")
  expect(toolbox.loaded()).toEqual([])
  expect(toolbox.read("s1").files["references/names.md"]).toContain("尼古喵喵")
  expect(toolbox.loaded()).toHaveLength(1)
})

it("enforces eight calls and five unique full Skill reads", async () => {
  const result = await runWritingResearch({ agent, toolbox })
  expect(result.calls).toHaveLength(8)
  expect(result.sources).toHaveLength(5)
  expect(result.calls.at(-1)).toMatchObject({ type: "finish" })
})
```

- [ ] **Step 2: Run focused web tests and verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/server/writing-research.test.ts src/server/writing-model.test.ts`

Expected: FAIL because the research modules do not exist.

- [ ] **Step 3: Implement deterministic normalized grep toolbox**

Reuse the normalization and occurrence-scoring principles from `completion-context-service.ts`, but return bounded snippets and expose the full global Skill catalog. `read(skillId)` must return the exact current version and every file. Track calls and unique loaded Skills inside the toolbox.

- [ ] **Step 4: Implement bounded agent research**

Expose tools with these exact inputs:

```ts
searchSkills: tool({ inputSchema: z.object({ query: z.string().trim().min(1).max(200) }) })
readSkill: tool({ inputSchema: z.object({ skillId: z.string().min(1) }) })
finishResearch: tool({ inputSchema: z.object({ reason: z.string().trim().min(1).max(1000) }) })
```

Stop when `finishResearch` executes or after eight tool calls. Reject a sixth unique `readSkill` with a tool result explaining the five-Skill limit, then force a terminal finish record. Preserve exact search queries and all result/source metadata.

- [ ] **Step 5: Add gateway methods using the existing configured model**

```ts
researchWriting(input, onCall, signal): Promise<WritingResearchResult>
streamWriting(prompt, signal): AsyncIterable<string>
```

The research method owns the AI SDK tool loop and invokes `onCall` after each persisted tool result. The stream method uses `streamText` without the completion path's 256-token limit, sets `maxRetries: 0`, and yields text deltas.

- [ ] **Step 6: Run focused/full web model tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/writing-research.test.ts src/server/writing-model.test.ts src/server/model.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: all selected tests and web typecheck pass.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/server/writing-research.ts apps/web/src/server/writing-research.test.ts apps/web/src/server/writing-model.ts apps/web/src/server/writing-model.test.ts apps/web/src/server/model.ts
git commit -m "feat: add agentic writing research"
```

### Task 4: Server-Owned Writing Task Lifecycle

**Files:**
- Create: `apps/web/src/server/writing-events.ts`
- Create: `apps/web/src/server/writing-task-service.ts`
- Create: `apps/web/src/server/writing-task-service.test.ts`
- Modify: `apps/web/src/server/runtime.ts`
- Modify: `apps/web/src/server/runtime.test.ts`

**Interfaces:**
- Consumes: Task 2 repository methods and Task 3 `researchWriting`/`streamWriting`.
- Produces: `createWritingTaskService` with `create`, `get`, `list`, `subscribe`, `updateEditedText`, `cancel`, `retry`, `delete`, and `stop`.

- [ ] **Step 1: Write failing lifecycle tests**

```ts
it("persists research before streaming generation and survives subscriber removal", async () => {
  const service = createWritingTaskService(deps)
  const task = await service.create(input)
  const unsubscribe = service.subscribe(task.id, listener)
  unsubscribe()
  await vi.waitFor(() => expect(service.get(task.id)?.status).toBe("completed"))
  expect(events.map(item => item.event.type)).toEqual(expect.arrayContaining(["research-call", "draft-append", "completed"]))
})

it("rejects the fourth active task for one tab", async () => {
  await Promise.all([1, 2, 3].map(() => service.create(input)))
  await expect(service.create(input)).rejects.toThrow("Three writing tasks are already active in this tab")
})
```

- [ ] **Step 2: Run focused tests and verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/server/writing-task-service.test.ts`

Expected: FAIL because service and hub do not exist.

- [ ] **Step 3: Implement a stable replayable task event hub**

Subscribers receive persisted events after an `afterSequence` cursor and then live events. Publishing must persist first and notify second. A listener failure must not fail task execution.

- [ ] **Step 4: Implement lifecycle and concurrency**

`create()` validates input, checks the active count transactionally, persists the task, and schedules `execute(taskId)` without awaiting completion. `execute` transitions through `researching` and `generating`, persists each research call and draft delta, and emits terminal completion only after the model stream ends successfully.

Cancellation aborts the task's controller, preserves its draft, and marks it cancelled. Failure preserves its draft and records the error. Retry creates a new attempt on the same task, resets terminal error and draft, and reuses the original requirement/context/anchor descriptor.

- [ ] **Step 5: Add runtime startup recovery and shutdown**

Construct one writing service in `makeRuntime()`, invoke `failInterruptedWritingTasks()` before accepting requests, expose it as `writingTasks`, and call `writingTasks.stop()` before closing the database during `resetRuntime()`.

- [ ] **Step 6: Run lifecycle/runtime tests and web typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/server/writing-task-service.test.ts src/server/runtime.test.ts && pnpm --filter @browser-distill/web typecheck`

Expected: all selected tests and typecheck pass.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/server/writing-events.ts apps/web/src/server/writing-task-service.ts apps/web/src/server/writing-task-service.test.ts apps/web/src/server/runtime.ts apps/web/src/server/runtime.test.ts
git commit -m "feat: run persistent writing tasks"
```

### Task 5: Writing Task REST and SSE APIs

**Files:**
- Create: `apps/web/src/app/api/writing-tasks/route.ts`
- Create: `apps/web/src/app/api/writing-tasks/route.test.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/route.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/route.test.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/events/route.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/events/route.test.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/cancel/route.ts`
- Create: `apps/web/src/app/api/writing-tasks/[id]/retry/route.ts`

**Interfaces:**
- Consumes: `runtime().writingTasks` from Task 4 and shared schemas from Task 1.
- Produces: HTTP endpoints consumed by the extension and management UI.

- [ ] **Step 1: Write failing route tests**

```ts
it("creates a task and queries normalized URL history", async () => {
  const created = await POST(request("POST", createInput))
  expect(created.status).toBe(202)
  const listed = await GET(new Request("http://local/api/writing-tasks?url=https%3A%2F%2Fexample.com%2Fdoc"))
  expect(await listed.json()).toMatchObject({ tasks: [{ requirement: createInput.requirement }] })
})

it("replays persisted events then streams live events", async () => {
  const response = await GET(new Request("http://local/api/writing-tasks/t1/events?after=1"), { params: Promise.resolve({ id: "t1" }) })
  expect(response.headers.get("content-type")).toContain("text/event-stream")
})
```

- [ ] **Step 2: Run route tests and verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/app/api/writing-tasks`

Expected: FAIL because the routes do not exist.

- [ ] **Step 3: Implement create/list/detail/update/delete/cancel/retry routes**

Return `202` for accepted task creation, `409` for the per-tab concurrency limit, `404` for missing tasks, and schema-backed `400` responses for malformed input. List supports `url`, `status`, and cursor pagination; omitting `url` yields global history.

- [ ] **Step 4: Implement SSE replay and cleanup**

Encode each event with an SSE `id` equal to its sequence and `data` equal to a validated JSON envelope. Replay all events after the requested cursor, subscribe to live events, send a heartbeat every 15 seconds, and unsubscribe/clear timers when the request aborts.

- [ ] **Step 5: Run route tests and web typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/app/api/writing-tasks && pnpm --filter @browser-distill/web typecheck`

Expected: all writing route tests and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/writing-tasks
git commit -m "feat: expose writing task APIs"
```

### Task 6: Persistent Completion Setting and Exact DOM Anchor Registry

**Files:**
- Create: `apps/extension/src/writing/settings.ts`
- Create: `apps/extension/src/writing/settings.test.ts`
- Create: `apps/extension/src/writing/anchor-registry.ts`
- Create: `apps/extension/src/writing/anchor-registry.test.ts`
- Create: `apps/extension/src/writing/messages.ts`
- Modify: `apps/extension/src/contents/editor-suggestions.ts`
- Modify: `apps/extension/src/background.ts`
- Modify: focused existing content/controller tests as required by the new default-off setting.

**Interfaces:**
- Consumes: existing `EditorAdapter`, `locateCaretNode`, live-tree disclosure, and adapter insertion events.
- Produces: `createWritingAnchorRegistry`, `readCompletionEnabled`, `setCompletionEnabled`, and handlers for `writing-capture-anchor`, `writing-check-anchor`, and `writing-insert`.

- [ ] **Step 1: Write failing setting and anchor tests**

```ts
it("defaults completion off and persists an explicit toggle", async () => {
  expect(await readCompletionEnabled(storage)).toBe(false)
  await setCompletionEnabled(storage, true)
  expect(await readCompletionEnabled(storage)).toBe(true)
})

it("keeps the last bookmark through blur but rejects node text mutation", () => {
  registry.observe(adapter, textNode, 4)
  registry.blur()
  expect(registry.freeze(adapter).ok).toBe(true)
  textNode.data = "changed"
  expect(registry.validate(anchorId)).toEqual({ ok: false, reason: "text-changed" })
})

it("does not accept a React replacement with identical text", () => {
  registry.observe(adapter, originalNode, 2)
  replaceWithCloneHavingSameText(originalNode)
  expect(registry.validate(anchorId)).toEqual({ ok: false, reason: "node-detached" })
})
```

- [ ] **Step 2: Run focused extension tests and verify failure**

Run: `pnpm --filter @browser-distill/extension test -- src/writing/settings.test.ts src/writing/anchor-registry.test.ts`

Expected: FAIL because the writing modules do not exist.

- [ ] **Step 3: Implement default-off persistent setting**

Use `chrome.storage.local` key `writing:completion-enabled`. Reading a missing value returns `false`. Broadcast `{ type: "completion-setting-changed", enabled }` to content scripts after updates.

- [ ] **Step 4: Implement bookmark/freeze/validate/consume registry**

Use a `WeakMap<Text, string>` for stable IDs within the document lifetime and a strong map only for frozen task anchors. Store exact node/root instances, offset, complete text, and a random document token. Blur never clears `lastBookmark`. Validation checks instance identity, `isConnected`, `ownerDocument`, root identity, snapshot equality, valid offset, and consumed state.

- [ ] **Step 5: Integrate without disabling page observation**

Refactor content startup so editor detection, selection observation, live-tree maintenance, writing bookmarks, and writing messages always run. Gate only prediction scheduling/requests on the completion setting. Opening popup/side panel and completion `deactivated` must not clear the registry.

- [ ] **Step 6: Route tab messages through the background safely**

For capture/check/insert, require a concrete sender/target tab and top frame, return typed errors for missing content scripts, and never retry insertion in another frame. The capture response includes the frozen descriptor and current structural context.

- [ ] **Step 7: Run focused and full extension tests**

Run: `pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/extension typecheck`

Expected: all extension tests and typecheck pass.

- [ ] **Step 8: Commit**

```bash
git add apps/extension/src/writing apps/extension/src/contents/editor-suggestions.ts apps/extension/src/background.ts apps/extension/src/completion
git commit -m "feat: capture safe writing anchors"
```

### Task 7: Extension Writing Client and Side-Panel State Model

**Files:**
- Create: `apps/extension/src/writing/task-client.ts`
- Create: `apps/extension/src/writing/task-client.test.ts`
- Create: `apps/extension/src/sidepanel-model.ts`
- Create: `apps/extension/src/sidepanel-model.test.ts`
- Modify: `apps/extension/src/api.ts`

**Interfaces:**
- Consumes: Task 1 task/event schemas, Task 5 APIs, and Task 6 content-script messages.
- Produces: a client for create/list/subscribe/edit/cancel/retry/delete/capture/check/insert and a pure reducer/view model for side-panel task cards.

- [ ] **Step 1: Write failing client and state tests**

```ts
it("reconnects an event stream after the last persisted sequence", async () => {
  const client = createWritingTaskClient({ fetch, eventSourceFactory })
  client.subscribe("t1", listener)
  emit({ taskId: "t1", sequence: 4, event: { type: "draft-append", text: "甲" } })
  disconnect()
  expect(eventSourceFactory).toHaveBeenLastCalledWith(expect.stringContaining("after=4"))
})

it("permits insertion only for completed, unconsumed, live-valid anchors", () => {
  expect(taskActions(completedTask, { anchorValid: true })).toContain("insert")
  expect(taskActions(failedTask, { anchorValid: true })).not.toContain("insert")
  expect(taskActions(completedTask, { anchorValid: false })).toEqual(expect.arrayContaining(["copy", "delete"]))
})
```

- [ ] **Step 2: Run focused tests and verify failure**

Run: `pnpm --filter @browser-distill/extension test -- src/writing/task-client.test.ts src/sidepanel-model.test.ts`

Expected: FAIL because client and model do not exist.

- [ ] **Step 3: Implement schema-valid REST/SSE client**

Parse every task and event with shared schemas, deduplicate events by sequence, append deltas exactly once, reconnect with the last cursor, and close subscriptions on explicit disposal. Route anchor operations through `chrome.tabs.sendMessage` to the active tab captured at task creation.

- [ ] **Step 4: Implement pure card-state transitions**

The model merges task snapshots and events, tracks draft versus edited text, exposes phase labels, enforces the three-active-task composer guard, and computes valid actions for each state. A user's first edit after completion initializes from `draft`; later stream events cannot overwrite terminal edited text.

- [ ] **Step 5: Run focused tests and extension typecheck**

Run: `pnpm --filter @browser-distill/extension test -- src/writing/task-client.test.ts src/sidepanel-model.test.ts && pnpm --filter @browser-distill/extension typecheck`

Expected: selected tests and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add apps/extension/src/writing/task-client.ts apps/extension/src/writing/task-client.test.ts apps/extension/src/sidepanel-model.ts apps/extension/src/sidepanel-model.test.ts apps/extension/src/api.ts
git commit -m "feat: add writing workspace client"
```

### Task 8: Replace the Side Panel and Update Popup Behavior

**Files:**
- Rewrite: `apps/extension/src/sidepanel.tsx`
- Rewrite: `apps/extension/src/sidepanel.css`
- Create: `apps/extension/src/sidepanel.test.tsx`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/style.css`
- Modify: `apps/extension/src/icon.tsx`
- Modify: `apps/extension/src/icon.test.ts`

**Interfaces:**
- Consumes: Task 6 completion settings/anchor messages and Task 7 client/state model.
- Produces: the user-facing single-column writing workspace and corrected popup actions.

- [ ] **Step 1: Write failing side-panel/popup UI tests**

```tsx
it("shows the default-off completion toggle, composer, and URL task stream", async () => {
  render(<SidePanel dependencies={deps} />)
  expect(screen.getByRole("checkbox", { name: "实时预测补全" })).not.toBeChecked()
  expect(screen.getByPlaceholderText(/描述写作需求/)).toBeVisible()
  expect(await screen.findByText("正在探索知识 Skill")).toBeVisible()
})

it("does not open the side panel for distillation and opens it for writing", async () => {
  render(<Popup dependencies={deps} />)
  await user.click(screen.getByRole("button", { name: "开始蒸馏" }))
  expect(chrome.sidePanel.open).not.toHaveBeenCalled()
  await user.click(screen.getByRole("button", { name: "编写文章" }))
  expect(chrome.sidePanel.open).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Run UI tests and verify failure**

Run: `pnpm --filter @browser-distill/extension test -- src/sidepanel.test.tsx src/icon.test.ts`

Expected: FAIL against the old knowledge side panel and popup behavior.

- [ ] **Step 3: Implement the approved layout A**

Render a header with completion toggle, a fixed requirement textarea and start action, then task cards in creation order. Cards show phase, research queries/results, loaded Skill names, streaming read-only text, completed editable text, and explicit invalid-anchor copy-only messaging.

- [ ] **Step 4: Wire task actions and concurrency feedback**

Capture/freeze before POST creation. Disable the composer start action at three active tasks. Persist edits before insertion. Confirm deletion, preserve copied text, allow retry/cancel only in valid states, and mark successful insertion consumed immediately.

- [ ] **Step 5: Remove old side-panel behavior and update popup**

Delete domain Skill fetching, distillation polling, diff/document tabs, and distillation runtime listeners from the side panel. Remove the `openPanel()` call from `distill()`. Rename the secondary popup action to **编写文章** and make that action the sole panel opener.

- [ ] **Step 6: Run full extension tests, typecheck, and production build**

Run: `pnpm --filter @browser-distill/extension test && pnpm --filter @browser-distill/extension typecheck && pnpm --filter @browser-distill/extension build`

Expected: tests/typecheck pass and Plasmo emits a production extension bundle.

- [ ] **Step 7: Commit**

```bash
git add apps/extension/src/sidepanel.tsx apps/extension/src/sidepanel.css apps/extension/src/sidepanel.test.tsx apps/extension/popup.tsx apps/extension/style.css apps/extension/src/icon.tsx apps/extension/src/icon.test.ts
git commit -m "feat: replace knowledge panel with writing workspace"
```

### Task 9: Global Writing History and Complete Data Reset

**Files:**
- Create: `apps/web/src/app/writing-history/page.tsx`
- Create: `apps/web/src/app/writing-history/writing-history.tsx`
- Create: `apps/web/src/app/writing-history/writing-history.test.tsx`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/settings/data-reset.tsx`
- Modify: `apps/web/src/app/settings/data-reset.test.ts`
- Modify: `apps/web/src/app/api/settings/clear/route.ts`
- Modify: route/reset tests as needed.

**Interfaces:**
- Consumes: Task 5 global list/detail/edit/retry/delete APIs.
- Produces: management history UI and verified global reset coverage.

- [ ] **Step 1: Write failing history and reset tests**

```tsx
it("filters global history and never offers DOM insertion", async () => {
  render(<WritingHistory initialTasks={tasks} />)
  await user.selectOptions(screen.getByLabelText("状态"), "failed")
  expect(screen.getByText("失败任务")).toBeVisible()
  expect(screen.queryByRole("button", { name: /插入/ })).toBeNull()
  expect(screen.getByRole("button", { name: "复制" })).toBeVisible()
})

it("states that all writing history is cleared", () => {
  render(<DataReset />)
  expect(screen.getByText(/写作任务历史/)).toBeVisible()
})
```

- [ ] **Step 2: Run focused UI/reset tests and verify failure**

Run: `pnpm --filter @browser-distill/web test -- src/app/writing-history src/app/settings/data-reset.test.ts`

Expected: FAIL because the history UI and copy do not exist.

- [ ] **Step 3: Implement global history UI**

Add navigation and a client view with URL/title, status, and date filters. Expand a task to show requirement, research trail, source Skills, draft/final result, and errors. Support copy, eligible retry, and confirmed deletion; never render insertion.

- [ ] **Step 4: Extend reset copy and endpoint verification**

Update the danger-zone explanation and confirmation to include writing tasks. Ensure the clear route invokes the repository transaction that deletes writing history and resets the runtime only after the transaction succeeds.

- [ ] **Step 5: Run web tests and typecheck**

Run: `pnpm --filter @browser-distill/web test && pnpm --filter @browser-distill/web typecheck`

Expected: all web tests and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/writing-history apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/src/app/settings/data-reset.tsx apps/web/src/app/settings/data-reset.test.ts apps/web/src/app/api/settings/clear/route.ts
git commit -m "feat: manage writing task history"
```

### Task 10: End-to-End Regression and Runtime Verification

**Files:**
- Modify only files required by failures found during this verification task.
- Add a regression test beside the component where each discovered failure originates.

**Interfaces:**
- Consumes: all prior tasks.
- Produces: a built extension, healthy restarted service, and recorded verification evidence.

- [ ] **Step 1: Run the complete automated suite**

Run: `pnpm test`

Expected: every workspace test passes.

- [ ] **Step 2: Run full typecheck and production builds**

Run: `pnpm typecheck && pnpm --filter @browser-distill/extension build && pnpm --filter @browser-distill/web build`

Expected: all commands exit zero and both bundles are produced.

- [ ] **Step 3: Restart the local web service and verify health**

Stop only the process tree currently listening for this project's web server on port 3000, start `pnpm --filter @browser-distill/web dev` hidden with stdout/stderr under `%TEMP%\browser-distill-runtime`, then request `http://127.0.0.1:3000/api/health`.

Expected: HTTP 200 with `{ "ok": true, "modelConfigured": true }`.

- [ ] **Step 4: Verify a real writing task through the HTTP APIs**

Create a task with a requirement that maps to a known Skill, a valid captured context fixture, and a unique diagnostic ID. Subscribe to its event stream and verify this ordering:

```text
preparing → researching → search/read/finish events → generating → draft deltas → completed
```

Verify the persisted task contains exact research queries, the expected Skill/version/files, a non-empty adaptive-length draft, and an editable final text.

- [ ] **Step 5: Verify extension interaction on the real Feishu page**

1. Place the caret in a Feishu text node.
2. Open the popup and click **Write article**.
3. Create a task and verify the pre-blur caret is frozen.
4. Confirm the draft continues while the side panel is closed and restores when reopened.
5. Edit the completed result and insert it at the exact saved offset.
6. Repeat after changing the anchored node text and verify insertion is disabled while copy remains available.
7. Start three long-running tasks and verify a fourth is blocked.
8. Refresh and verify URL history remains but old anchors are copy-only.

- [ ] **Step 6: Inspect diagnostics and fix only evidenced regressions**

For every failure, add a minimal failing test in its owning module, implement the smallest correction, rerun that module's tests, and then repeat Steps 1–5. Do not bundle unrelated cleanup.

- [ ] **Step 7: Run final cleanliness checks**

Run: `git diff --check && git status --short`

Expected: no whitespace errors; only pre-existing user-owned untracked or modified files remain outside the committed feature work.
