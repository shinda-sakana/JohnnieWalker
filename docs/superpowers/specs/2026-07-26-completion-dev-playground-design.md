# Completion Dev Playground Design

## Goal

Create an independent `apps/completion-dev` browser application for manually exercising the
installed extension's real completion content script against representative document-editor DOM
and input-event models. The playground must make completion timing, matching, pruning, expansion,
insertion, and failure behavior observable without copying completion logic into the app.

## Scope

The first release covers:

- native `textarea`;
- a generic `contenteditable` document;
- a Feishu-style block editor;
- a Yuque-style ProseMirror editor;
- a DingTalk-style nested editable canvas;
- deterministic and real-API prediction modes;
- preloaded Chinese document contexts and caret positions;
- structured live logs, assertions, filters, copy, and JSON export.

It does not reproduce vendor styling, private vendor APIs, collaborative editing, virtualized
off-screen blocks, or automated Playwright extension loading. The mock editors reproduce only the
DOM, selection, mutation, and input-event properties relevant to the extension adapters.

## Architecture

`apps/completion-dev` is a Vite React application served on `127.0.0.1`. It is a host page, not a
second implementation of the completion engine. A developer loads the existing Plasmo extension,
opens the playground, selects a mock editor and scenario, and interacts with the editor normally.

The extension gains an opt-in debug bridge. It is enabled only when all of these conditions hold:

1. the page hostname is `localhost` or `127.0.0.1`;
2. the URL contains `completionDebug=1`;
3. the page contains the playground marker
   `<meta name="browser-distill-completion-playground" content="1">`.

The bridge emits sanitized structured events from the real controller and session lifecycle as
`browser-distill:completion-debug` DOM `CustomEvent`s. The playground listens for those events and
renders them. Production sites never enable the bridge.

## Prediction Modes

The default deterministic mode keeps the real controller, adapters, trie, popup, keyboard handling,
and insertion code, but replaces only the network completion provider on the recognized playground
page. The playground exposes its active candidate fixture through a marker element in the DOM. The
content script reads and validates 5–10 candidate strings, preserves the request's anchor and
revision, applies a configurable delay, and can return a configured failure. This makes loading,
stale cancellation, retries, branch expansion, and insertion reproducible.

Real API mode calls `api.complete` unchanged. The mode is read when each request starts, so switching
it affects the next request without reloading the extension.

The bridge never accepts executable code or arbitrary extension commands. Fixture data is limited
to candidates, delay, and a boolean failure flag.

## Mock Editors

Each editor implements the same scenario contract:

```ts
type EditorScenario = {
  id: string
  name: string
  description: string
  initialBlocks: string[]
  caret: { block: number; offset: number }
  candidates: string[]
}
```

- Native mode renders one `textarea` and positions `selectionStart`/`selectionEnd`.
- Generic mode renders a single rich `contenteditable` root with paragraph children.
- Feishu mode renders a document canvas containing individually editable block nodes under stable
  Feishu-like data attributes.
- Yuque mode renders a `.ProseMirror` root with paragraph nodes and browser-native selection.
- DingTalk mode renders an outer document shell with a nested editable writing canvas and block
  wrappers.

The vendor mocks use selectors already recognized by `createSiteAdapters`. If a selector changes,
the related playground assertion must fail rather than silently falling back without reporting it.

## Scenarios and Controls

Built-in scenarios cover:

- initial idle prediction after 1,000 ms;
- matching manual input along a single-child trie path without a request;
- reaching a branch and immediately extending the trie;
- mismatching input and empty-trie input causing delayed reprediction;
- caret movement clearing the tree and restarting the idle cycle;
- selection replacement being classified as mismatch;
- paste insertion;
- IME composition with intermediate events ignored;
- keyboard selection using digits, arrows, Enter, and Escape;
- delayed response cancellation and a forced prediction failure.

The toolbar selects editor, scenario, deterministic/real provider, response delay, and forced
failure. Actions reset the scenario, focus the caret, clear logs, pause capture, copy visible logs,
and download all logs as JSON.

## Diagnostics

Every log entry follows:

```ts
type CompletionDebugEntry = {
  sequence: number
  timestamp: number
  source: "playground" | "extension"
  category: "dom" | "input" | "anchor" | "session" | "effect" | "request" | "popup" | "insertion" | "error"
  name: string
  data: Record<string, unknown>
}
```

The extension logs state transitions with prior/next phase and revision; dispatched session events;
effects; timer scheduling/cancellation; request start/success/failure/abort; input classification;
anchor changes; popup/loading rendering; and insertion verification. Trie data is serialized as
candidate edge text and node counts, not `Map` objects.

The playground additionally records trusted DOM input, beforeinput, composition, selection, focus,
blur, and key events for its editor roots. Text fields in logs are capped, and secrets such as API
headers are never logged.

The diagnostic panel supports category/source filters, text search, pause without dropping stored
entries, clear, copy, and JSON download. A bounded ring buffer retains the newest 2,000 entries.

## Assertions

A scenario assertion engine consumes the same log stream and reports pending, passing, or failing
checks. Assertions are event-sequence based rather than pixel based. Examples include:

- an anchor change is followed by a 1,000 ms schedule and request;
- loading appears only when no trie exists;
- matching input on a non-branch path has no intervening request;
- branch arrival produces an immediate request;
- mismatch closes the popup and schedules 1,000 ms;
- composition input does not consume the trie until composition ends;
- a selected edge is followed by verified insertion.

Assertions are diagnostic aids and do not alter editor or extension behavior.

## Testing

Pure units receive Vitest coverage:

- scenario fixture validation and editor selection;
- debug event schema, sanitization, and ring-buffer behavior;
- deterministic provider configuration parsing;
- assertion state transitions;
- extension debug enablement and event serialization.

Component tests verify scenario reset, caret placement, fixture publication, log filtering, and JSON
export. Existing extension controller/session tests remain the authority for completion semantics.

Manual acceptance runs the built extension with the playground and checks all five editor modes in
deterministic mode. The workspace `test`, `typecheck`, and `build` commands must include the new app.

## Security and Failure Handling

- Debugging is disabled unless the strict localhost, query, and marker checks all pass.
- Debug payloads are bounded and sanitized before crossing into the page.
- Malformed fixtures fall back to the real API only in real mode; deterministic mode returns a
  visible logged error and does not silently send document context to the backend.
- Playground listener and DOM event registrations are removed during React cleanup.
- Exported logs contain exactly the bounded in-memory entries visible to the diagnostic system.

## Success Criteria

A developer can start the playground, load the extension, choose any mock editor, and reproduce the
core completion flows while seeing correlated page and extension logs. Deterministic candidates
produce stable branch behavior, and real API mode remains available. No completion implementation is
copied into the playground, and the debug bridge cannot activate on Feishu, Yuque, DingTalk, or any
other production host.
