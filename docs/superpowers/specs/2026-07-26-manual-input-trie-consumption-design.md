# Manual Input Trie Consumption Design

## Goal

Keep the completion trie synchronized when users type text that matches an existing recommendation.
Matching input consumes the trie locally without generating redundant recommendations. Empty-tree,
mismatching, destructive, or unverifiable input invalidates the trie and starts the existing
one-second prediction cycle.

## Trusted Input Delta

Editor adapters report input metadata instead of a generic input notification:

- `inputType` from the native `InputEvent` when available;
- `data` when the editor exposes inserted text;
- whether the change belongs to active IME composition;
- the bounded context after the mutation.

The controller retains the last verified context for the active editor and anchor. It derives the
inserted text by comparing the previous and current text before the collapsed caret. Event `data`
is a hint, not authority: the derived suffix must agree with the observed context. This supports
standard typing, paste, voice input, handwriting input, and editor-specific input bridges without
trusting inconsistent third-party event metadata.

A delta is consumable only when it represents a pure insertion at the tracked collapsed caret.
Deletion, replacement, undo, redo, selection replacement, editor normalization, missing context,
or an ambiguous diff is treated as an external mismatch.

IME composition does not consume the trie between `compositionstart` and `compositionend`. After
composition ends, the finalized inserted string is derived and processed once.

## Trie Consumption

The trie exposes a Unicode-aware operation that consumes a string from the current root one code
point at a time. It returns either:

- `matched`, with the consumed endpoint promoted to the new root; or
- `mismatch`, without mutating the input trie.

Promotion discards sibling paths that no longer match the document. The session appends consumed
text to `committedText`, increments its revision, and renders compressed edges from the promoted
root.

After a full match:

- If the promoted root has exactly one child and is not terminal, the user is still traversing one
  unambiguous edge. Render the remaining compressed continuation and make no request.
- If the promoted root has multiple children, the user has reached a branch point. Preserve and
  render all existing branches, then immediately request new continuations and merge them beneath
  the promoted root.
- If the promoted root is terminal, immediately request expansion as well, even when it also has
  children.
- If the promoted root has no children, keep the root as the surviving path and immediately request
  expansion.

The immediate expansion uses the updated context, committed text, anchor, and revision. It does not
show the initial loading view because a surviving trie already exists; current candidates remain
visible until the response merges.

## Mismatch and Empty Trie

If the trie is empty, any external insertion is a mismatch. If any inserted code point is absent
from the current trie path, the complete input transaction is a mismatch; partial prefix matches
are not retained.

Mismatch handling:

1. increment the revision;
2. clear the trie, highlighted edge, pending selection, and committed path;
3. cancel the active request;
4. close the popup;
5. retain the latest verified anchor and context;
6. schedule prediction after exactly 1,000 ms of further inactivity.

Repeated external input resets the timer. When it elapses, the existing loading popup appears and
the local completion service receives the latest context.

## Controller and Adapter Responsibilities

Adapters preserve native input metadata and expose enough post-change context to classify a pure
insertion. The controller owns the pre-change snapshot, verifies deltas, and dispatches one of:

- `external-input-matched` with inserted text and the post-input anchor;
- `external-input-mismatched` for empty trie, destructive changes, or ambiguous mutations.

The session reducer remains the sole owner of trie state, pruning, revision changes, immediate
expansion effects, popup rendering, and delayed reprediction effects.

Internal candidate insertion remains separate. Its synthetic input event is ignored by the
controller's existing internal-insertion guard and continues through the verified selection path.

## Concurrency and Failure Handling

Every matched or mismatched external transaction increments the revision and cancels any request
whose anchor/revision is no longer current. Late responses are discarded. A matched branch-point
expansion starts immediately; subsequent typing consumes the surviving trie and cancels that
expansion if the revision changes.

If the adapter cannot prove a pure insertion, it must invalidate and repredict rather than risk
inserting or displaying text from a trie that no longer corresponds to the document.

## Testing

Unit tests cover:

- Unicode and emoji string consumption;
- single- and multi-code-point matches;
- matches across a compressed edge;
- atomic mismatch after a partially matching prefix;
- branch, terminal, and leaf expansion decisions;
- no request while traversing an unambiguous path;
- immediate request at a branch point;
- empty-tree mismatch and delayed prediction;
- deletion, replacement, paste, and ambiguous editor mutations;
- IME suppression and finalized composition consumption;
- request cancellation and stale-response rejection;
- internal insertion remaining distinct from manual input.

## Acceptance Criteria

- Matching manual input advances and prunes the trie without a model request while the path remains
  unambiguous.
- Reaching a branch, terminal, or leaf immediately expands the surviving trie while retaining its
  visible candidates.
- Empty-tree, mismatching, destructive, and unverifiable input restarts prediction after one second.
- Multi-character and Unicode input is processed atomically by code point.
- IME composition is never intercepted or incrementally consumed.
- No stale response can merge after any manual input revision.
