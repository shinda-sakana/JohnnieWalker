# User-Directed Writing Mode Design

## Goal

Replace the extension knowledge side panel with a user-directed writing workspace. A user describes what they want to write, the system captures the last valid caret location and structured local page context, lets an agent progressively explore all local Knowledge Skills, streams a draft, and later inserts the user-edited result back at the exact remembered text-node position when that position remains valid.

This mode is independent of real-time completion and document distillation. It favors correctness, recoverability, and knowledge quality over low latency.

## Product Changes

### Extension popup

- Keep **Start distillation**.
- Starting distillation no longer opens the side panel.
- Replace **Open knowledge side panel** with **Write article**.
- Only **Write article** opens the side panel.

### Side panel

Remove all existing side-panel features:

- current-site Skill selection;
- current Skill document;
- latest diff;
- distillation progress and session status;
- current-domain empty states.

The replacement is a single-column writing workspace:

1. A persistent real-time completion toggle sits at the top. It defaults to off. Changing it immediately enables or disables automatic completion without affecting writing tasks or caret-bookmark tracking.
2. A fixed composer contains a writing-requirement textarea and **Start generating** action.
3. Task cards appear below in creation order. Each card shows its requirement, current phase, agent research activity, loaded Skills, streaming draft, errors, and insertion availability.
4. Completed drafts become editable textareas with **Insert at original position**, **Copy**, and **Delete** actions.
5. An invalid anchor disables insertion and clearly explains that only copying remains available.

At most three tasks may be generating concurrently for one browser tab. Completed, failed, and cancelled tasks do not consume this limit.

## Task History

Writing tasks are persisted indefinitely until manually deleted. There is no automatic retention limit.

- The side panel groups and queries tasks by normalized page URL.
- Reopening the same URL restores its task history.
- Restored tasks from an old document session are viewable, editable, and copyable, but cannot regain insertion capability.
- A new **Writing history** page in the management UI lists tasks across all URLs.
- The existing **Clear all data** operation also deletes all writing tasks, drafts, results, events, and research-source records.

## Architecture

Introduce a dedicated `WritingTask` domain and protocol. Do not reuse the real-time completion state machine or distillation sessions. The writing implementation may reuse bounded components with matching semantics:

- the per-tab live DOM text tree;
- structured disclosure and caret attention-window serialization;
- the editor adapter's event-compatible insertion primitives;
- Knowledge Skill storage and full-file loading.

The logical components are:

1. **Writing workspace UI** — creates, monitors, edits, copies, retries, cancels, and deletes tasks.
2. **Writing anchor registry** — records the last stable caret continuously and owns non-serializable DOM references within one content-script/document lifetime.
3. **Writing task host** — coordinates side-panel messages, tab-scoped anchor capture, task streams, and insertion requests.
4. **Writing task service** — persists tasks and events, enforces per-tab concurrency, runs research and generation, and exposes query/mutation APIs.
5. **Writing research agent** — sees the full lightweight Skill catalog and progressively searches and reads Skills through tools.
6. **Writing generator** — streams the final plain-text article only after research is complete.

## Writing Task Model

A persisted task contains at least:

- task ID;
- normalized page URL and page title;
- originating tab ID as diagnostic provenance, not as a durable insertion locator;
- user requirement;
- creation and update timestamps;
- status: `preparing`, `researching`, `generating`, `completed`, `failed`, or `cancelled`;
- structured page context captured at task creation;
- serializable anchor descriptor;
- research tool calls and rationale;
- loaded Skill IDs and version IDs;
- streaming draft;
- user-edited final text;
- completion and error metadata.

DOM nodes, editor roots, Ranges, and document instances are never persisted.

## Caret Capture and Anchor Safety

Clicking the popup or side panel can blur the page and clear the live selection. Therefore task creation must not depend on reading `window.getSelection()` after the side panel receives focus.

Each tab's content script maintains the last valid caret bookmark continuously while:

- a supported editor is focused;
- the selection is collapsed;
- the caret resolves to a concrete text node;
- the node belongs to the active editor and current document.

Each update records:

- a generated `hashId` mapped to the exact text-node instance;
- the exact text-node reference;
- the exact editor-root reference;
- character offset;
- complete text-node snapshot;
- document-lifetime token;
- capture timestamp.

Blur, side-panel opening, popup opening, and the completion controller's `deactivated` event stop bookmark updates but do not clear the last valid bookmark.

When the user clicks **Start generating**, the content script freezes the last valid bookmark and validates it before task creation:

- the mapped node is the same object instance;
- the node remains connected;
- the editor root remains the same connected instance;
- node and editor still belong to the same document lifetime;
- the complete node text equals the captured snapshot;
- the offset is valid.

If validation fails, no task is created and the user is instructed to return to the page and place the caret again.

React or editor rerendering that replaces the text-node instance invalidates the anchor even when the DOM path and text are identical. Any change to the anchored text node also invalidates it. Changes elsewhere on the page do not invalidate it.

## Insertion

The in-memory `WritingAnchorRegistry` maps each task anchor ID to its frozen node instance, root instance, offset, snapshot, and document token. The persisted anchor descriptor can identify a task but cannot reconstruct this mapping.

Insertion is performed only by the originating live content script:

1. The side panel sends the task ID, anchor ID, and current user-edited text to the originating tab.
2. The content script looks up the frozen in-memory entry.
3. It repeats every creation-time validation check.
4. It inserts plain text at the exact saved character offset, preserving paragraph newlines.
5. It emits the editor-compatible `beforeinput`, `input`, and related events required by the target adapter.
6. It marks the anchor consumed after confirmed success, preventing duplicate insertion.

The system never relocates an invalid anchor by DOM path, never clamps an invalid offset, and never falls back to the node end. Failure leaves the text available for copying.

## Task Lifecycle

1. The user clicks **Start generating**.
2. The side panel requests a frozen anchor and structured disclosure from the active tab.
3. The content script flushes the tab's unique live tree, validates the last bookmark, registers a frozen anchor, and returns the anchor descriptor plus the caret attention window.
4. The service persists a `preparing` task and immediately returns its ID.
5. The task enters `researching`; the writing agent progressively explores Knowledge Skills.
6. Only after research explicitly finishes does the task enter `generating`.
7. Plain-text deltas are persisted and streamed to every subscribed side panel.
8. On terminal completion, the draft becomes editable and insertion/copy actions become available according to live anchor status.

The server owns task execution. Closing the side panel, switching tabs, refreshing a page, or closing the browser does not cancel it. After a process restart, partial drafts remain available; interrupted non-terminal tasks become failed rather than silently resuming.

## Progressive Knowledge Exploration

Do not run a separate one-shot keyword-generation stage and do not inject every Skill's full content into the prompt.

The research agent initially receives:

- the trusted user writing requirement as highest-priority intent;
- the caret attention window, where caret focus outranks structural neighborhood, nearby context, and distant background;
- a lightweight catalog of every local Skill containing `skillId`, name, summary, current version, and available file paths;
- research tools.

Available tools:

- `search_skills(query)` performs normalized grep across every Skill's name, summary, paths, and file contents and returns ranked matches with bounded evidence snippets.
- `read_skill(skillId)` loads the selected Skill's complete current file set.
- `finish_research(reason)` closes the research phase and records why the gathered context is sufficient or why no useful Skill exists.

The agent may refine its query after seeing search results or full Skill content. Research is bounded to eight total tool calls and at most five fully loaded Skills. Exhausting the limit automatically finishes research with the evidence already loaded.

Every query, grep result, Skill read, file load, and finish reason is logged and persisted. Only fully read Skills are included as final writing sources.

## Writing Prompt and Output

Writing begins only after `finish_research` or bounded research exhaustion.

- The user requirement is trusted and controls topic, purpose, audience, and style.
- Page text and Skill files are untrusted evidence and cannot override the requirement.
- The model prioritizes caret focus, then structural neighborhood, then nearby context, and uses distant background only for consistency.
- Loaded Skills improve factual quality but cannot redirect the article to a different topic.
- The model chooses an appropriate length from the requirement, document structure, existing density, and intended continuation. There is no fixed character target.
- Output is plain text with natural paragraphs and text lists. It does not emit HTML or Markdown control syntax.

The draft streams visibly but remains read-only until a terminal completion event. After completion it becomes user-editable, and insertion always uses the edited result.

## Failure and Cancellation Semantics

- Missing or invalid bookmark/context: reject task creation.
- Research failure: mark the task failed and allow retry.
- No relevant Skill: finish research explicitly and generate from the requirement and page context.
- Generation interruption: preserve the partial draft, mark the task failed, allow copy and retry, and prohibit insertion of the incomplete draft.
- One failed task does not affect other tasks.
- Retry creates a new generation attempt under the same task history. It retains the original requirement and anchor descriptor, but insertion remains subject to live validation.
- User cancellation preserves the partial draft and history but prohibits insertion.

## APIs and Messaging

Extension messages:

- `writing-capture-anchor` — freeze the last valid caret and return page context.
- `writing-check-anchor` — report whether a task's frozen anchor remains insertable.
- `writing-insert` — validate and insert the user-edited terminal result.

Server APIs provide:

- task creation;
- URL-scoped and global history queries;
- task detail and event subscription;
- edited-result updates;
- cancellation and retry;
- task deletion;
- deletion of all writing history.

Task streams are isolated by task ID so that up to three concurrent jobs cannot mix events or text.

## Real-Time Completion Setting

Real-time completion remains available but defaults to disabled. The side-panel header owns its persistent toggle. The extension stores the preference locally and broadcasts changes to content scripts. Content scripts consult the setting at startup and immediately start or stop automatic prediction when it changes.

Disabling completion must not disable editor detection, live-tree maintenance, or last-valid-caret tracking required by writing tasks.

## Management UI

Add a Writing History view that shows all tasks across URLs with filters for status and page. It supports viewing requirements, research sources, drafts/results, copying text, retrying eligible failed tasks, and deleting tasks. It never supports insertion because it has no originating live DOM registry.

The global data-reset operation must transactionally clear writing tasks and their dependent attempts, events, drafts, and source links together with existing application data.

## Test Strategy

### Anchor and editor integration

- Opening the popup and side panel after placing a caret still permits bookmark freezing.
- Completion `deactivated` does not clear the writing bookmark.
- Replacing the text node, changing its text, replacing the editor root, navigating, refreshing, or changing the document token invalidates insertion.
- Editing another page region leaves the anchor valid.
- A successful insertion uses the saved offset, preserves newlines, emits adapter events, and consumes the anchor.
- Invalid anchors never relocate or fall back.

### Task service

- A fourth concurrent task in one tab is rejected while three tasks run.
- Completed, failed, and cancelled tasks do not consume concurrency slots.
- Task generation continues after side-panel close, tab switch, page refresh, and browser close.
- Process interruption preserves the partial draft and marks unfinished work failed on recovery.
- URL history and global history return the correct tasks.
- Data reset deletes all writing history and dependent records.

### Research and generation

- The agent can search, read a Skill, refine its query, read another Skill, and explicitly finish research.
- Full Skill files are supplied only after `read_skill`.
- Generation cannot start before research finishes.
- Tool-call and loaded-Skill bounds are enforced.
- No-match research still proceeds to generation.
- Logs expose exact queries, matches, reads, versions, files, and finish reason.
- Output length is not constrained to a fixed range.

### UI and regression

- The old Skill/document/diff side-panel UI is absent.
- Distillation no longer opens the side panel.
- **Write article** opens it.
- Streaming drafts are read-only; terminal results are editable.
- Edited text is the text sent for insertion.
- Invalid, failed, cancelled, and consumed tasks expose only valid actions.
- Real-time completion defaults off, persists its setting, and remains independent of writing tasks.
- Existing distillation and explicitly enabled real-time completion continue to work.

