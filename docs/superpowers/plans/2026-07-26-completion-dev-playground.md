# Completion Dev Playground Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an independent Vite playground that hosts five representative editor DOM models and exposes correlated page/extension diagnostics while exercising the installed extension's real completion implementation.

**Architecture:** `apps/completion-dev` owns scenarios, editor mocks, controls, assertions, and a bounded diagnostic console. The extension retains its real controller, adapters, trie, popup, and insertion behavior, while an opt-in localhost bridge adds structured telemetry and a deterministic completion provider selected from validated DOM fixture data.

**Tech Stack:** TypeScript 5.8, React 18, Vite 7, Vitest 3, Testing Library, jsdom, Plasmo MV3, DOM CustomEvent.

## Global Constraints

- Enable the extension bridge only for `localhost` or `127.0.0.1`, `completionDebug=1`, and the exact playground meta marker.
- Never copy controller, session, trie, adapter, popup, or insertion logic into `apps/completion-dev`.
- Retain at most 2,000 sanitized log entries and cap individual logged strings at 500 characters.
- Deterministic fixtures contain only 5–10 candidates, delay from 0–10,000 ms, and a boolean failure flag.
- Real API mode must continue to call `api.complete` unchanged.
- Mock vendor editors reproduce relevant DOM and input behavior, not vendor branding or private APIs.
- Preserve the user's existing `apps/web/next-env.d.ts`, `.superpowers/brainstorm`, and `tmp` changes.

---

### Task 1: Scaffold the App and Validate Scenario Fixtures

**Files:**
- Create: `apps/completion-dev/package.json`
- Create: `apps/completion-dev/index.html`
- Create: `apps/completion-dev/tsconfig.json`
- Create: `apps/completion-dev/vite.config.ts`
- Create: `apps/completion-dev/src/main.tsx`
- Create: `apps/completion-dev/src/scenarios.ts`
- Test: `apps/completion-dev/src/scenarios.test.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `EditorKind = "native" | "contenteditable" | "feishu" | "yuque" | "dingtalk"`.
- Produces: `EditorScenario`, `SCENARIOS`, and `validateScenario(value): EditorScenario`.
- Produces: workspace script `dev:completion` serving `127.0.0.1:4173` with `completionDebug=1` documented in console output.

- [x] **Step 1: Write failing fixture-validation tests**

```ts
it("accepts a five-candidate Chinese scenario", () => {
  expect(validateScenario({
    id: "branching",
    name: "分支扩展",
    description: "沿公共前缀输入后到达分支",
    initialBlocks: ["项目已完成需求评审，下一步"],
    caret: { block: 0, offset: 13 },
    candidates: ["进入开发阶段。", "进入测试阶段。", "安排技术评审。", "同步项目风险。", "确认交付计划。"],
  }).id).toBe("branching")
})

it.each([[], ["a", "b", "c", "d"], Array.from({ length: 11 }, (_, index) => `${index}`)])(
  "rejects candidate counts outside five through ten",
  candidates => expect(() => validateScenario({ ...validScenario, candidates })).toThrow(),
)
```

- [x] **Step 2: Run the scenario test and verify RED**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/scenarios.test.ts`

Expected: FAIL because the workspace package and `validateScenario` do not exist.

- [x] **Step 3: Add the Vite package and minimal scenario model**

Use React 18 to match the extension, Vite's React plugin, Vitest with `environment: "jsdom"`, and a
strict tsconfig extending `../../tsconfig.base.json`. Implement explicit runtime checks for IDs,
non-empty block text, in-range caret positions, and 5–10 non-empty unique candidates. Add fixtures
for idle generation, shared-prefix matching, mismatch, caret movement, replacement, paste, IME,
keyboard selection, delayed cancellation, and forced failure.

- [x] **Step 4: Run the fixture tests and verify GREEN**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/scenarios.test.ts`

Expected: PASS.

- [x] **Step 5: Commit the scaffold**

```powershell
git add -- package.json apps/completion-dev
git commit -m "feat: scaffold completion dev playground"
```

---

### Task 2: Render Five Editor Models and Place the Caret

**Files:**
- Create: `apps/completion-dev/src/editor-model.ts`
- Create: `apps/completion-dev/src/editor-model.test.tsx`
- Create: `apps/completion-dev/src/components/EditorStage.tsx`
- Create: `apps/completion-dev/src/components/EditorStage.test.tsx`
- Create: `apps/completion-dev/src/test/setup.ts`

**Interfaces:**
- Consumes: `EditorKind` and `EditorScenario` from `scenarios.ts`.
- Produces: `editorDescriptor(kind)` with exact roots `.docx-editor`, `.ProseMirror.lake-engine`, and `.suite-editor [data-editor-root]`.
- Produces: `placeScenarioCaret(root, kind, caret): void`.
- Produces: `<EditorStage kind scenario resetToken onDomEvent />`.

- [x] **Step 1: Write failing descriptor and caret tests**

```tsx
it.each([
  ["feishu", ".docx-editor"],
  ["yuque", ".ProseMirror.lake-engine"],
  ["dingtalk", ".suite-editor [data-editor-root]"],
] as const)("renders the %s adapter selector", (kind, selector) => {
  const { container } = render(<EditorStage kind={kind} scenario={scenario} resetToken={0} onDomEvent={vi.fn()} />)
  expect(container.querySelector(selector)).not.toBeNull()
})

it("places a collapsed native caret at the fixture offset", () => {
  const { getByRole } = render(<EditorStage kind="native" scenario={scenario} resetToken={0} onDomEvent={vi.fn()} />)
  expect((getByRole("textbox") as HTMLTextAreaElement).selectionStart).toBe(scenario.caret.offset)
})
```

- [x] **Step 2: Run editor tests and verify RED**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/editor-model.test.tsx src/components/EditorStage.test.tsx`

Expected: FAIL because editor descriptors and components are missing.

- [x] **Step 3: Implement focused mock DOM models**

Render native textarea, generic paragraph contenteditable, individually editable Feishu blocks under
`.docx-editor`, Yuque paragraphs under `.ProseMirror.lake-engine`, and DingTalk blocks inside
`.suite-editor > [data-editor-root]`. Use React refs and `useLayoutEffect` to reset text, place a
collapsed Range or native selection, focus the actual editable node, and emit one playground reset
event. Register `beforeinput`, `input`, `compositionstart`, `compositionend`, `focus`, `blur`,
`keydown`, and document `selectionchange`, removing all listeners during cleanup.

- [x] **Step 4: Run editor tests and verify GREEN**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/editor-model.test.tsx src/components/EditorStage.test.tsx`

Expected: PASS with all five models and cleanup assertions.

- [x] **Step 5: Commit editor models**

```powershell
git add -- apps/completion-dev/src/editor-model.ts apps/completion-dev/src/editor-model.test.tsx apps/completion-dev/src/components apps/completion-dev/src/test
git commit -m "feat: add completion editor mock models"
```

---

### Task 3: Build the Structured Diagnostic Store and Console

**Files:**
- Create: `apps/completion-dev/src/diagnostics.ts`
- Test: `apps/completion-dev/src/diagnostics.test.ts`
- Create: `apps/completion-dev/src/components/DiagnosticConsole.tsx`
- Test: `apps/completion-dev/src/components/DiagnosticConsole.test.tsx`
- Create: `apps/completion-dev/src/export-logs.ts`
- Test: `apps/completion-dev/src/export-logs.test.ts`

**Interfaces:**
- Produces: `CompletionDebugEntry`, `DebugCategory`, and `sanitizeDebugData`.
- Produces: `createDiagnosticStore(capacity = 2_000)` with `append`, `clear`, `snapshot`, and `subscribe`.
- Produces: `filterEntries(entries, filters)` and `serializeEntries(entries): string`.
- Produces: `<DiagnosticConsole store />` with pause, filters, search, clear, copy, and download.

- [x] **Step 1: Write failing ring-buffer and sanitization tests**

```ts
it("retains the newest entries in sequence order", () => {
  const store = createDiagnosticStore(2)
  store.append(entry("first")); store.append(entry("second")); store.append(entry("third"))
  expect(store.snapshot().map(item => item.name)).toEqual(["second", "third"])
})

it("caps nested strings and removes forbidden keys", () => {
  expect(sanitizeDebugData({ text: "x".repeat(600), authorization: "secret" })).toEqual({
    text: `${"x".repeat(500)}…`,
    authorization: "[redacted]",
  })
})
```

- [x] **Step 2: Run diagnostic tests and verify RED**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/diagnostics.test.ts src/export-logs.test.ts src/components/DiagnosticConsole.test.tsx`

Expected: FAIL because the store, exporter, and console do not exist.

- [x] **Step 3: Implement the bounded store and diagnostic UI**

Assign monotonic sequence numbers at append time and sanitize recursive records/arrays with depth and
item limits. Pausing freezes rendered results but continues storing events. Copy uses
`navigator.clipboard.writeText`; download creates one JSON Blob URL, clicks an anchor, and revokes
the URL. Filters operate on source, category, and case-insensitive serialized text.

- [x] **Step 4: Run diagnostic tests and verify GREEN**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/diagnostics.test.ts src/export-logs.test.ts src/components/DiagnosticConsole.test.tsx`

Expected: PASS.

- [x] **Step 5: Commit diagnostics**

```powershell
git add -- apps/completion-dev/src/diagnostics.ts apps/completion-dev/src/diagnostics.test.ts apps/completion-dev/src/export-logs.ts apps/completion-dev/src/export-logs.test.ts apps/completion-dev/src/components/DiagnosticConsole.tsx apps/completion-dev/src/components/DiagnosticConsole.test.tsx
git commit -m "feat: add completion diagnostic console"
```

---

### Task 4: Add the Secure Extension Debug Protocol and Provider

**Files:**
- Create: `apps/extension/src/completion/debug.ts`
- Test: `apps/extension/src/completion/debug.test.ts`
- Create: `apps/extension/src/completion/playground-provider.ts`
- Test: `apps/extension/src/completion/playground-provider.test.ts`
- Modify: `apps/extension/src/completion/controller.ts`
- Modify: `apps/extension/src/completion/controller.test.ts`
- Modify: `apps/extension/src/contents/editor-suggestions.ts`
- Create: `apps/completion-dev/src/bridge.ts`
- Test: `apps/completion-dev/src/bridge.test.ts`

**Interfaces:**
- Produces: `isCompletionDebugPage(location, document): boolean`.
- Produces: `CompletionDebugSink = (category, name, data) => void` and `createDomDebugSink(window)`.
- Produces: `readPlaygroundProviderConfig(document)` and `createPlaygroundCompletionProvider(configReader, sink)`.
- Adds optional `debug?: CompletionDebugSink` to `createCompletionController` dependencies.
- Produces: page marker/config publication and listener for `browser-distill:completion-debug`.

- [x] **Step 1: Write failing security and provider tests**

```ts
it.each([
  ["https://feishu.cn/?completionDebug=1", true, false],
  ["http://127.0.0.1:4173/", true, false],
  ["http://127.0.0.1:4173/?completionDebug=1", false, false],
  ["http://127.0.0.1:4173/?completionDebug=1", true, true],
])("gates debug mode for %s marker=%s", (url, marker, expected) => {
  expect(isCompletionDebugPage(new URL(url), documentWithMarker(marker))).toBe(expected)
})

it("returns fixture candidates with request anchor and revision", async () => {
  const complete = createPlaygroundCompletionProvider(() => ({ mode: "deterministic", delayMs: 0, fail: false, candidates }), vi.fn())
  await expect(complete(request)).resolves.toMatchObject({
    anchorFingerprint: request.anchorFingerprint,
    revision: request.revision,
    candidates,
  })
})
```

- [x] **Step 2: Run bridge tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/completion/debug.test.ts src/completion/playground-provider.test.ts src/completion/controller.test.ts && pnpm --filter @browser-distill/completion-dev test -- src/bridge.test.ts`

Expected: FAIL because the protocol and instrumentation do not exist.

- [x] **Step 3: Implement strict enablement and deterministic provider**

Read config from a dedicated marker element's JSON text. Reject extra keys, invalid mode, invalid
candidate count, duplicates, strings over 1,000 characters, and delay outside 0–10,000 ms. Honor
AbortSignal during delay and emit request start/success/failure/abort events. In real mode call the
existing `api.complete(input, signal)` directly.

When debug mode is enabled, add Feishu/Yuque/DingTalk selector adapters on localhost with unique
playground IDs before generic adapters so the mock pages verify vendor selector resolution despite
not using production hostnames.

- [x] **Step 4: Instrument controller lifecycle without changing semantics**

Emit sanitized debug records for dispatched events, previous/next phase and revision, effects,
timer scheduling/cancellation, anchor changes, pure insertion matched/mismatched classification,
request lifecycle, popup/loading/close, and insertion verification. Controller tests must assert
representative sequences while all existing behavioral assertions remain unchanged.

- [x] **Step 5: Implement the page bridge and verify GREEN**

The app publishes config whenever mode, candidates, delay, or failure changes; listens for the exact
debug event; validates `detail` before appending; and removes the listener on cleanup.

Run: `pnpm --filter @browser-distill/extension test -- src/completion/debug.test.ts src/completion/playground-provider.test.ts src/completion/controller.test.ts && pnpm --filter @browser-distill/completion-dev test -- src/bridge.test.ts`

Expected: PASS with existing controller behavior intact.

- [x] **Step 6: Commit the debug bridge**

```powershell
git add -- apps/extension/src/completion apps/extension/src/contents/editor-suggestions.ts apps/completion-dev/src/bridge.ts apps/completion-dev/src/bridge.test.ts
git commit -m "feat: add localhost completion debug bridge"
```

---

### Task 5: Assemble Controls, Assertions, and Playground Layout

**Files:**
- Create: `apps/completion-dev/src/assertions.ts`
- Test: `apps/completion-dev/src/assertions.test.ts`
- Create: `apps/completion-dev/src/components/ScenarioControls.tsx`
- Create: `apps/completion-dev/src/App.tsx`
- Test: `apps/completion-dev/src/App.test.tsx`
- Create: `apps/completion-dev/src/styles.css`
- Create: `apps/completion-dev/README.md`

**Interfaces:**
- Consumes: scenarios, `EditorStage`, diagnostic store/console, and bridge publisher/listener.
- Produces: `evaluateAssertions(scenarioId, entries): AssertionResult[]`.
- Produces: complete three-column responsive playground UI and run instructions.

- [x] **Step 1: Write failing event-sequence assertion tests**

```ts
it("passes matched-path only when no request occurs before the next branch", () => {
  expect(evaluateAssertions("matching-path", [
    debug("input", "external-input-matched"),
    debug("session", "state-transition", { phase: "showing" }),
    debug("input", "external-input-matched"),
    debug("request", "start"),
  ])).toContainEqual(expect.objectContaining({ id: "no-request-before-branch", status: "passed" }))
})

it("fails mismatch timing when the scheduled delay is not 1000ms", () => {
  expect(evaluateAssertions("mismatch", [
    debug("input", "external-input-mismatched"),
    debug("effect", "schedule-prediction", { delayMs: 250 }),
  ])).toContainEqual(expect.objectContaining({ id: "mismatch-idle-delay", status: "failed" }))
})
```

- [x] **Step 2: Run assertion tests and verify RED**

Run: `pnpm --filter @browser-distill/completion-dev test -- src/assertions.test.ts src/App.test.tsx`

Expected: FAIL because assertions and the assembled app are missing.

- [x] **Step 3: Implement controls, assertions, and fixture publication**

Controls select five editor kinds, built-in scenarios, deterministic/real mode, 0–10,000 ms delay,
and forced failure. Reset increments `resetToken`; focus restores the scenario caret; clear affects
only logs. Render assertion chips as pending/passed/failed and recompute from stored entries without
mutating the editor or dispatching extension commands.

- [x] **Step 4: Implement the responsive diagnostic layout**

Use a compact three-column desktop layout (controls, editor, diagnostics), collapsing to one column
below 1,000 px. Keep the editor surface visually neutral and make focus, selection, event source,
provider mode, extension-connected status, and failed assertions visible. Do not imitate vendor
logos, colors, or trade dress.

- [x] **Step 5: Run app tests and verify GREEN**

Run: `pnpm --filter @browser-distill/completion-dev test`

Expected: PASS for fixtures, editor DOM, diagnostics, bridge, assertions, and App interaction.

- [x] **Step 6: Document manual acceptance**

The README must specify:

```text
1. pnpm --filter @browser-distill/extension dev
2. Load apps/extension/build/chrome-mv3-dev in Chrome developer mode.
3. pnpm dev:completion
4. Open http://127.0.0.1:4173/?completionDebug=1
5. Confirm “插件日志已连接”, then run each editor/scenario combination.
```

Include expected request timing for matching, mismatch, caret movement, composition, and forced
failure, plus how to export logs.

- [x] **Step 7: Commit the assembled playground**

```powershell
git add -- apps/completion-dev
git commit -m "feat: assemble completion dev playground"
```

---

### Task 6: Full Verification and Review

**Files:**
- Modify: `docs/superpowers/plans/2026-07-26-completion-dev-playground.md`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: a fully verified workspace and completed checklist.

- [x] **Step 1: Run focused tests**

Run: `pnpm --filter @browser-distill/completion-dev test && pnpm --filter @browser-distill/extension test`

Expected: both suites pass with zero failures.

- [x] **Step 2: Run workspace verification**

Run each command separately:

```powershell
pnpm test
pnpm typecheck
pnpm build
git diff --check
```

Expected: every command exits 0 and the workspace includes the Vite production build.

- [x] **Step 3: Inspect the built extension and app**

Verify the extension manifest retains its all-frame content script and service worker. Verify
`apps/completion-dev/dist/index.html` exists and contains no copied completion implementation.

- [x] **Step 4: Request code review and resolve findings**

Review specifically for debug-gate bypass, accidental context leakage, listener cleanup, stale
request behavior, editor selector precedence, and divergence from existing controller semantics.

- [x] **Step 5: Mark the plan complete and commit review fixes**

```powershell
git add -- apps/completion-dev apps/extension/src/completion apps/extension/src/contents/editor-suggestions.ts docs/superpowers/plans/2026-07-26-completion-dev-playground.md package.json pnpm-lock.yaml
git commit -m "test: verify completion dev playground"
```
