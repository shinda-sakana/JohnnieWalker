# Document Exploration Visualization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a drag-controlled `Visualize` trace mode that reconstructs the Agent's explored document tree from persisted snapshot nodes and access events.

**Architecture:** The server exposes a lightweight immutable node index with each session detail. Pure client helpers convert ordered events into replay steps and derive the visible ancestor-complete tree at any slider position. A focused React component renders the horizontal tree while the existing session explorer owns mode selection and SSE updates.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, SQLite-backed session service, CSS.

## Global Constraints

- `Visualize` is a third peer mode beside `Simple` and `Raw`.
- Replay is controlled only by dragging the progress slider; there is no autoplay.
- The tree grows from left to right and renders only explored nodes plus their required ancestors.
- Existing Simple and Raw behavior remains unchanged.
- Existing SSE updates extend the replay without stealing a historical slider position.
- Do not introduce a graph or animation dependency.

---

### Task 1: Lightweight snapshot node index

**Files:**
- Modify: `apps/web/src/server/document-sessions.ts`
- Test: `apps/web/src/server/document-sessions.test.ts`

**Interfaces:**
- Produces: `snapshotNodes: ExplorationNodeIndexItem[]` on `getSessionDetail()`.
- `ExplorationNodeIndexItem` contains `id`, optional `parentId`, `tag`, optional `role`, optional `label`, `summary`, and `childCount`.

- [ ] **Step 1: Write a failing service test** asserting that session detail includes the root and descendants with correct `parentId`, truncates the text into `summary`, and does not expose full node text or attributes.
- [ ] **Step 2: Run** `pnpm --filter @browser-distill/web test -- src/server/document-sessions.test.ts` and confirm the missing `snapshotNodes` assertion fails.
- [ ] **Step 3: Add a pure depth-first index builder** in `document-sessions.ts`, normalize whitespace, cap summaries at 120 characters, and attach the index to detail responses only when the stored snapshot exists.
- [ ] **Step 4: Re-run the focused test** and confirm it passes.

### Task 2: Deterministic exploration replay model

**Files:**
- Create: `apps/web/src/app/read-sessions/exploration-tree.ts`
- Create: `apps/web/src/app/read-sessions/exploration-tree.test.ts`

**Interfaces:**
- Consumes: `ExplorationNodeIndexItem[]` and existing `TimelineEvent[]`.
- Produces: `buildExplorationReplay(nodes, events)` returning ordered steps and a node lookup; `explorationStateAt(replay, step)` returning visible nodes with depth, visit count, first-visit step, state flags, and current-step status.

- [ ] **Step 1: Write failing tests** for chronological ordering, root-only step zero, ancestor completion, `read_content`, `search_snapshot`, `finish_reading`, repeat visit counts, unknown node fallback, and clamped step values.
- [ ] **Step 2: Run** `pnpm --filter @browser-distill/web test -- src/app/read-sessions/exploration-tree.test.ts` and confirm the module is missing.
- [ ] **Step 3: Implement event parsing** from `event.nodeIds`, `input.nodeId`, `input.nodeIds`, `input.regionId`, and JSON `outputSummary`; accept only IDs found in the index, preserving unknown explicit IDs under a synthetic root.
- [ ] **Step 4: Implement cumulative replay state** with tool-derived flags `exposed`, `read`, `searchHit`, and `evidence`; calculate ancestors from `parentId` without revealing siblings.
- [ ] **Step 5: Re-run the replay model tests** and confirm they pass.

### Task 3: Visualize component and slider behavior

**Files:**
- Create: `apps/web/src/app/read-sessions/exploration-visualizer.tsx`
- Create: `apps/web/src/app/read-sessions/exploration-visualizer.test.ts`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: `{ nodes, events, sessionId }`.
- Owns: selected replay step, selected node, and follow-the-end state.

- [ ] **Step 1: Write failing pure behavior tests** for `nextReplayStep(previousStep, previousTotal, nextTotal, sessionChanged)`: session changes go to the new end; users at the old end follow new SSE steps; users reviewing history keep their step.
- [ ] **Step 2: Implement `ExplorationVisualizer`** with a labelled range input, step counter, current tool label, empty state, horizontal depth columns, SVG/CSS connector lines, node buttons, state badges, and a selected-node details panel.
- [ ] **Step 3: Add scoped CSS** using the existing warm surface, accent, success, and danger tokens; give the canvas bounded vertical height with two-axis scrolling and responsive node widths.
- [ ] **Step 4: Run** `pnpm --filter @browser-distill/web test -- src/app/read-sessions/exploration-visualizer.test.ts` and confirm it passes.

### Task 4: Session trace integration

**Files:**
- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`
- Modify: `apps/web/src/app/read-sessions/timeline.test.ts` only if shared typing requires it.

**Interfaces:**
- Extends `Detail` with `snapshotNodes`.
- Extends `recordView` to `"simple" | "raw" | "visualize"`.

- [ ] **Step 1: Add the `Visualize` peer button** to the existing trace view switch.
- [ ] **Step 2: Render `ExplorationVisualizer` instead of `.agent-timeline`** while Visualize is selected; hide timeline category filters and new-record scrolling controls only in this mode.
- [ ] **Step 3: Preserve Simple/Raw markup and behavior** without branching inside each timeline entry beyond the existing simple/raw content choice.
- [ ] **Step 4: Run all read-session and document-session tests** with `pnpm --filter @browser-distill/web test -- src/app/read-sessions src/server/document-sessions.test.ts`.

### Task 5: Verification and delivery

**Files:**
- Verify all modified files.

- [ ] **Step 1: Format** the modified Web files with the repository Prettier command.
- [ ] **Step 2: Run** `pnpm --filter @browser-distill/web test` and require zero failures.
- [ ] **Step 3: Run** `pnpm --filter @browser-distill/web typecheck` and require exit code 0.
- [ ] **Step 4: Run** `pnpm --filter @browser-distill/web build` and require a successful Next.js production build.
- [ ] **Step 5: Run** `git diff --check`, review the final diff against the approved design, and commit the implementation.
