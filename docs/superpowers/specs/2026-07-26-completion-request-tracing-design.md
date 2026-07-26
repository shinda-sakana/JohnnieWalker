# Completion Request Tracing Design

## Goal

Make predictor flashing and missing-result failures diagnosable from the playground log without exposing document or knowledge-base content.

## Trace model

Each prediction attempt receives a monotonically unique `requestId`. Every controller, live-tree, stream, session-effect, and popup diagnostic emitted for that attempt carries the same identifier. Events that happen before an attempt exists, such as focus and anchor detection, carry the next revision and current anchor fingerprint instead.

The controller owns the trace because it is the boundary that creates and aborts prediction requests. It records the active request and the reason it was superseded, canceled, completed, or failed.

## Events

The trace covers:

- request creation with revision, adapter ID, and sanitized anchor fingerprint;
- live-tree flush start and completion;
- caret mapping completion and whether a node was found;
- initial and caret disclosure completion with node counts and tree version;
- transport start;
- each stream envelope with phase, event type, candidate ID, and sequence, but never generated text;
- stream completion with elapsed time and terminal, incomplete, and total candidate counts;
- stream rejection with error name, message, and stack;
- request abortion with an explicit reason such as `anchor-changed`, `input-mismatch`, `deactivated`, `destroyed`, or `superseded`;
- popup loading, rendering, and closing with the originating request ID and session event/effect reason.

## Privacy and volume

Document text, generated candidate text, knowledge content, credentials, and request payloads are excluded. Anchors are represented by a short digest plus structural offsets. High-frequency append events retain metadata only. Logs remain enabled only on the completion playground debug page.

## Implementation boundaries

The session reducer remains behaviorally unchanged. The controller enriches effects with diagnostic context at execution time and wraps popup calls so every UI transition has a reason. A small trace helper owns IDs, sanitized snapshots, and candidate summaries, allowing deterministic unit tests without DOM or network access.

## Tests

Tests verify that:

1. all events for one request share a request ID;
2. replacing an active request records `superseded` before the next request starts;
3. anchor movement and destruction record their distinct abort reasons;
4. normal stream completion records candidate state counts;
5. stream failure records error details and the popup close reason;
6. emitted diagnostics contain no candidate or document text.

Existing controller, session, popup, and production-build tests must continue to pass.
