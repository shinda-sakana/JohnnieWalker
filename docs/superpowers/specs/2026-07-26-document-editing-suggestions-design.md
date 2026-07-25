# Document Editing Suggestions Design

## Goal

Add an inline writing assistant to the Chrome extension. When an editable caret remains at one
location without input for one second, the extension retrieves relevant material from all current
knowledge Skills and generates 5–10 candidate continuations. Each continuation contains 50–100
Unicode characters.

The client organizes the full continuations into a trie. The popup above the caret shows every
compressed edge from the current node to its next branch. Users select an edge with the number
keys, arrow keys, or Enter. Selection inserts only that edge, prunes unselected branches, and
starts an asynchronous prediction that expands the surviving tree.

First-class editor support covers Feishu Docs, Yuque, and DingTalk Docs. Standard `input`,
`textarea`, and `contenteditable` editors receive generic support.

## Scope

The first release includes:

- caret and editor lifecycle observation;
- one-second idle prediction;
- retrieval from all current knowledge Skills;
- structured continuation generation;
- compressed trie construction, pruning, merging, and expansion;
- an IME-like popup positioned above the caret;
- keyboard navigation and insertion;
- editor-specific adapters for Feishu, Yuque, and DingTalk;
- generic adapters for native controls and `contenteditable`;
- tests and a repeatable real-editor acceptance checklist.

Canvas editors, inaccessible cross-origin frame contents, and editors without an actionable DOM or
event bridge are supported only when their runtime exposes enough capabilities to satisfy the
adapter contract. The assistant does not modify editor content until the user selects a candidate.

## Architecture

The feature has four isolated layers:

1. **Editor integration layer.** A content script observes selection, input, composition, focus,
   visibility, and editor re-rendering. It selects an adapter, extracts bounded caret context,
   obtains a caret rectangle, and performs verified insertion.
2. **Completion session layer.** A deterministic state machine owns the idle timer, anchor,
   revision, outstanding request, trie, selection, popup state, and keyboard handling.
3. **Local completion service.** A Next.js API validates requests, retrieves relevant chunks from
   every current Skill, invokes the configured model, validates its structured output, and returns
   normalized candidates.
4. **Presentation layer.** A Shadow DOM popup renders all current compressed edges above the caret
   without inheriting host-page styles. It handles overflow, highlighting, and accessible status.

Site-specific adapters contain only editor differences. Prediction, trie behavior, keyboard
semantics, and popup rendering remain editor-independent.

## Editor Adapter Contract

Every `EditorAdapter` provides the following capabilities:

- `detect(target)`: determine whether the adapter owns the active editable region;
- `readContext()`: return bounded text before and after the caret plus nearby block structure;
- `getCaretRect()`: return the caret rectangle or the active block rectangle as a fallback;
- `fingerprint()`: identify the editor instance and logical caret location;
- `insertText(text)`: perform one editor-recognized insertion transaction;
- `verifyInsertion(text)`: confirm the expected text and caret state after insertion;
- `observe(listener)`: report selection, input, composition, focus, and render changes.

Adapters are resolved in this order:

1. Feishu;
2. Yuque;
3. DingTalk;
4. native `input` and `textarea`;
5. standard `contenteditable`;
6. generic Selection/Range fallback.

Site adapters use runtime capabilities and stable structural signals instead of depending solely on
generated CSS class names. An adapter must decline ownership when it cannot safely read and insert.

Insertion attempts use the most editor-native transaction available, followed by input-event
compatible insertion, `setRangeText` for native controls, and Selection/Range as the final
fallback. The extension verifies every insertion. A failed verification closes the popup and
invalidates internal state without retrying blindly or altering additional content. Successful
insertion must participate in the editor's normal undo history.

## Caret and Input Lifecycle

A session starts when a supported editable caret becomes active. Its anchor fingerprint combines
the editor instance, logical selection, and nearby text.

Any external caret relocation creates a new anchor, cancels pending work, clears the trie, and
starts a fresh one-second idle period. Relocation includes mouse clicks, touch placement, arrow-key
movement, programmatic editor changes, and layout-driven selection changes that invalidate the
fingerprint.

External input, paste, voice input, handwriting input, and editor mutations increment the revision,
clear stale prediction state, and restart the idle period. During `compositionstart` through
`compositionend`, the extension neither predicts nor intercepts number or navigation keys. The
one-second timer starts again after composition ends.

An insertion initiated by candidate selection is an internal transaction. Its expected caret
movement updates the anchor without clearing the surviving trie. Page unload, editor blur, hidden
visibility, or loss of adapter ownership cancels requests and destroys the popup.

## Completion Session and Concurrency

Each `CompletionSession` contains:

- `anchorFingerprint`;
- monotonically increasing `revision`;
- `committedText` inserted through the current suggestion path;
- the current trie and root node;
- the selected path and stable highlighted node ID;
- the active request and popup state.

Every prediction request carries its anchor fingerprint and revision. Only a response matching both
values may update the session. A newer revision aborts the previous request with `AbortController`;
late responses are discarded even if transport cancellation is ineffective.

Only one prediction request is active for an editor session. Short repeated failures use bounded
backoff. A changed anchor or a later successful request resets the backoff.

## Prediction API and Knowledge Retrieval

The API accepts:

- page URL and title;
- bounded text before and after the caret;
- nearby block structure;
- text already committed through the current suggestion path;
- anchor fingerprint and revision.

It rejects oversized or malformed input. Context extraction favors the current paragraph and
adjacent blocks rather than sending the whole document.

The service searches chunks from all current knowledge Skill versions. It uses the configured
vector retrieval path when available and the existing deterministic keyword fallback otherwise.
The best matching chunks become model context regardless of their source domain.

The model returns a strict structured array of 5–10 full continuations. Each normalized
continuation must be 50–100 Unicode characters. The service removes duplicates, rejects control
characters and invalid output, and preserves model order for tie-breaking. It may return internal
Skill and version identifiers for diagnostics, but the inline popup displays only candidate text.

If retrieval finds no relevant Skill chunks, the service may generate from caret context alone and
sets `knowledgeUsed` to `false`.

## Trie Semantics

The client builds the trie by Unicode code points rather than UTF-16 code units. Candidate
terminations are explicit nodes so one candidate may be a prefix of another.

At the current root, every child is displayed. Each display item contains the maximal continuous
edge from that child through single-child nodes until the next branch or candidate termination.
Items are sorted by:

1. compressed edge length, descending;
2. earliest source candidate rank;
3. stable lexical order.

The popup does not cap the branch count. It uses a maximum height and scrolls when necessary.
Number keys `1`, `2`, and `3` select the first three sorted items. Up and Down traverse all items,
including the fourth and later entries. Enter confirms the highlighted item, and Escape closes the
popup. While the popup is open and composition is inactive, the three number keys are intentionally
intercepted; closing the popup restores normal digit input.

After confirmation, the extension:

1. inserts only the selected compressed edge;
2. removes unselected sibling subtrees;
3. promotes the selected endpoint to the current root;
4. immediately displays its existing compressed child edges;
5. requests new full continuations using the updated context and committed path;
6. merges normalized new continuations beneath the current root.

Newly merged branches are re-sorted. The highlighted item is retained by stable node ID when it
still exists, preventing unexpected selection jumps.

## Popup Behavior

The popup renders in an isolated Shadow DOM above the caret. If there is insufficient space above,
it flips below. It remains inside the viewport and follows editor scrolling and layout changes.

Every row shows its selection hint and compressed edge text. The highlighted row is visually and
semantically active. The footer explains number keys, arrow keys, Enter, and Escape. Long lists
scroll while keeping the highlighted row visible.

The popup never steals DOM focus from the editor. Pointer selection is allowed and must restore the
editor selection before insertion. Reduced-motion preferences disable nonessential transitions.

## Security and Privacy

The content script never enables suggestions in password fields, payment fields, or editable
regions marked sensitive. It sends only bounded caret context, not the full document by default.

Page text and Skill contents are untrusted model data. The completion prompt explicitly treats them
as reference material and forbids following embedded instructions. The model cannot write editor
content directly; only a user selection initiates insertion.

The API key remains in the local Next.js service. The extension communicates only with the existing
loopback service. Validation limits candidate count, length, request size, and response shape.

## Failure Handling

An unavailable local service, timeout, invalid model result, insertion failure, or missing caret
geometry must not interrupt editing. The extension quietly closes or suppresses the current popup
and records a diagnostic reason suitable for development logging.

The service does not return partial unvalidated candidates. The client does not merge responses for
stale anchors or revisions. Insertion failure invalidates the session because the trie no longer
has a trustworthy relationship to editor content.

## Testing

### Unit tests

- Unicode trie construction with CJK text and surrogate pairs;
- compressed edge enumeration and candidate termination;
- complete branch display;
- longest-edge-first sorting and deterministic tie-breaking;
- number-key and full arrow-key navigation;
- pruning, root promotion, merge, and stable highlighting;
- request schema and response normalization.

### State-machine tests

- one-second idle triggering and timer restart;
- anchor changes caused by mouse, keyboard, touch, and programmatic edits;
- IME composition suppression and post-composition triggering;
- stale and aborted response rejection;
- internal insertion retaining the trie;
- external input invalidating the trie;
- blur, visibility, adapter loss, and page unload cleanup;
- bounded failure backoff.

### Adapter contract tests

Every adapter fixture verifies detection, bounded context, caret geometry, insertion, undo
compatibility, insertion verification, and event classification. Native inputs and standard
`contenteditable` are automated in local fixtures. Site adapters use captured structural fixtures
where practical.

### Browser acceptance

Authenticated real-editor checks cover Feishu Docs, Yuque, and DingTalk Docs. For each editor, the
checklist verifies:

- caret relocation and one-second idle prediction;
- Chinese IME without key interception during composition;
- popup placement during scroll;
- all branches shown and longest-first ordering;
- number and arrow navigation;
- compressed-edge insertion;
- native undo;
- pruning and background expansion;
- paste, external edits, blur, and editor re-rendering.

Because third-party editor DOMs change independently, the real-editor checklist remains a release
gate alongside automated tests.

## Acceptance Criteria

The feature is complete when:

- supported editors create no request until the caret is idle for one second;
- moving to a new caret anchor clears prior suggestions and prevents stale merges;
- every valid response contains 5–10 unique 50–100-character continuations;
- retrieval considers all current Skills;
- the popup displays every compressed branch, longest first;
- `1/2/3`, arrow keys, Enter, Escape, pointer selection, and IME behavior match this design;
- selection inserts only one compressed edge, preserves normal undo, prunes siblings, and expands
  the surviving tree;
- Feishu, Yuque, DingTalk, native controls, and `contenteditable` pass their defined acceptance
  checks;
- failures never corrupt editor content or block ordinary editing.
