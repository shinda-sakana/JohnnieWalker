# Streaming Completion Performance Design

## Goal and measurement

Reduce perceived completion latency so that, in the local development environment, the P95 time from prediction request start to the first selectable non-empty candidate is no more than 2,000 ms.

The first selectable candidate is the measurement endpoint. Incomplete streamed candidates may be displayed but remain disabled. If the model exceeds two seconds, the UI continues showing generation progress and records an SLA miss; it does not inject a local template or restart the request merely to satisfy the metric.

## Architecture

One user prediction is a request family containing two independent model phases:

1. `fast-seed` receives a small precomputed context, exposes no tools, and prioritizes one complete candidate.
2. After the first candidate becomes terminal, `branch-expand` receives that candidate and the current trie summary, may call PageContext and Knowledge Skill tools, and generates exactly two additional candidates.

The phases share a client completion session and request-family identifier, so the UI presents one continuous prediction. Expansion failure never removes a valid seed candidate.

## PageContext

PageContext is an ephemeral, tab-scoped structured page index. It is not a Knowledge Skill, is not returned by `listKnowledgeSkills`, and is never persisted in the knowledge database.

On page entry, the extension deterministically parses the editor and surrounding document into:

- page metadata and outline;
- stable structural nodes and section paths;
- current section text and summary;
- caret neighborhood;
- recent edit records;
- a monotonically increasing context version.

The editor adapter immediately applies patches for input, paste, finalized IME text, undo/redo where observable, and completion insertion. A MutationObserver marks affected regions dirty and performs debounced local reparsing. Periodic validation or structural instability triggers a broader rebuild. Node identity combines an editor-provided stable ID where available with a structural path and content digest.

PageContext exposes structured operations such as `getPageOutline`, `readPageNode`, `readCaretNeighborhood`, `searchPageText`, and `getRecentEdits`. Only the expansion phase can call these tools.

## Fast context

The extension derives a bounded FastContext before prediction: page title, current section path, a compact section summary, caret neighborhood, and recent edits. `fast-seed` receives FastContext directly and cannot call PageContext or Knowledge Skill tools. Page indexing must not block seed generation; when the index is not ready, the existing caret neighborhood is sufficient fallback input.

## Streaming transport

The content script opens a long-lived `chrome.runtime.connect` port to the background service worker. The background worker performs the authenticated Web API request, reads its stream, and forwards normalized events to the content script. Cancellation, page deactivation, port disconnect, and request-family replacement propagate an AbortSignal to the server request.

The server emits newline-delimited JSON. Each line is a complete schema-valid event; neither server nor client attempts to repair partial JSON. The byte-stream parser alone buffers incomplete network lines.

## Stream protocol

Seed candidates use events shaped like:

```json
{"type":"candidate-start","candidateId":"c1","baseRevision":12}
{"type":"append","candidateId":"c1","sequence":1,"text":"团队将根据本次评审结论，"}
{"type":"append","candidateId":"c1","sequence":2,"text":"优先完成核心功能开发与风险验证，"}
{"type":"terminal","candidateId":"c1","sequence":3}
```

Expansion candidates may fork from an existing candidate:

```json
{"type":"fork","candidateId":"c2","parentCandidateId":"c1","forkOffset":13}
{"type":"append","candidateId":"c2","sequence":1,"text":"先集中处理高风险技术问题，"}
{"type":"terminal","candidateId":"c2","sequence":2}
```

`candidateId` is stable and unique inside the request family. Sequence numbers must be contiguous per candidate. Duplicate events are idempotently ignored; future sequence numbers may be buffered within a strict bound and otherwise fail that candidate. `forkOffset` is measured in Unicode code points. A fork must reference a known parent prefix at a valid boundary.

Append events immediately update the preview trie. A non-empty candidate becomes selectable only after a terminal event. The requested 50-100 Unicode-code-point length is model guidance rather than a validation boundary; the server retains a defensive maximum to bound pathological output. Invalid events isolate their candidate and never clear other valid candidates. Final terminal candidates are deduplicated. One seed plus exactly two requested branches produces at most three displayed candidates; extra model output is ignored and missing branches are not retried merely to fill the count.

## Incremental branch generation

Branch expansion must not call a whole-batch `generate` operation. It uses a streaming model call whose text protocol is JSON Lines: each completed line contains one full continuation as `{"text":"..."}`. The server buffers only the current incomplete line. As soon as one line parses, it computes the Unicode fork offset from the seed and immediately emits that branch's `fork`, `append`, and `terminal` events before reading the next model token.

The popup therefore evolves continuously: the seed remains selectable, an in-progress branch may be shown in muted styling while its line is incomplete, and each parsed branch becomes normally styled, numbered, and selectable only after its terminal event. Enter, number keys, and pointer selection ignore every non-terminal branch.

Malformed or empty lines are isolated and logged without removing the seed or prior branches. Duplicate continuations are ignored. Cancellation stops future tokens but preserves terminal candidates already merged into the current trie. Expansion completion emits the final terminal count without replacing or rebuilding existing candidates.

The server owns model-output normalization and emits only validated protocol events. The browser never consumes provider-specific token formats.

## Trie and UI behavior

Streaming events incrementally extend the existing trie. The popup displays incomplete candidates with a generating state and disables pointer, number-key, and Enter selection for them. Terminal candidates use the existing complete-candidate selection flow. Candidates remain in stable source order rather than being sorted by text length: the seed is first, followed by branch one and branch two in model-output order. Streaming text growth never moves a row, and numeric shortcuts remain aligned to those stable positions.

The model is prompted to reuse a high-confidence prefix and introduce meaningful divergence at different positions. The seed phase completes one path before expansion begins; expansion does not delay first selection.

## Concurrency and consistency

Each event is scoped by `sessionId`, `requestFamilyId`, `anchorFingerprint`, `pageContextVersion`, `trieRevision`, and phase (`fast-seed` or `branch-expand`).

- Caret relocation, unmatched input, or page change cancels the request family and clears its trie.
- Matching user input consumes and prunes the local trie without automatically cancelling the stream.
- Later events that map through stable candidate identity and fork offset to the retained subtree continue to merge; events for pruned paths are dropped.
- Selecting a terminal candidate cancels the old request family, inserts the full candidate, and starts prediction from the new caret.
- PageContext patches outside the active section and caret neighborhood do not invalidate a stream. Changes to the active section structure, caret neighborhood, or anchor do.
- Reconnection does not resume provider tokens. Already terminal candidates remain available; incomplete candidates fail and may be rebuilt by a new expansion request.

## Failure behavior

- A seed failure removes incomplete seed previews and uses the existing retry backoff.
- An expansion failure preserves terminal candidates, does not flash the loading popup, and may retry expansion independently.
- A PageContext tool error causes expansion to continue with the seed and bounded context.
- Invalid, out-of-range, duplicate, or disallowed out-of-order events are logged and isolated by candidate.
- Page content remains untrusted reference data in prompts and tool results and cannot become model instructions through structural parsing.

## Component boundaries

- `PageContextIndexer`: builds and incrementally maintains the tab-scoped index.
- `PageContextToolbox`: exposes bounded structured reads over one index version.
- `CompletionStreamPort`: manages extension ports, request families, cancellation, and stream messages.
- `FastSeedRunner`: constructs the tool-free seed request.
- `BranchExpandRunner`: performs tool-enabled branch expansion.
- `CompletionEventNormalizer`: converts provider output to validated NDJSON events.
- `StreamingTrieAssembler`: validates sequence and fork semantics and merges events idempotently.
- Existing completion session and popup: render incomplete disabled previews and terminal selectable candidates.

## Telemetry and acceptance

Record `context_ready_ms`, `request_open_ms`, `first_byte_ms`, `first_preview_ms`, `first_terminal_ms`, `expand_complete_ms`, tool count and duration, input/output token usage, terminal candidate count, cancellation reason, and protocol failures.

The acceptance metric is P95 `first_terminal_ms <= 2000` in a defined local-development run. Fixed simulated streams separately measure client parsing, port forwarding, trie assembly, and rendering overhead. Real-model runs measure end-to-end seed latency so provider time is not hidden by deterministic fixtures.

## Verification

Automated coverage includes:

- PageContext full build, edit patches, dirty-region reconciliation, rebuild, and version invalidation;
- NDJSON split at arbitrary byte boundaries, Unicode text, duplicate lines, bounded reordering, malformed events, and interrupted streams;
- incomplete candidates remaining muted and unselectable, with every non-empty terminal candidate becoming immediately selectable;
- expansion JSONL split at arbitrary token boundaries, with each completed line producing branch events before the provider stream ends;
- malformed and duplicate expansion lines being isolated without removing prior terminal candidates;
- Unicode-code-point fork construction and invalid-fork isolation;
- matching-input pruning with continued merge of mappable events and rejection of pruned branches;
- cancellation on relocation, mismatch, selection, port disconnect, and request-family replacement;
- seed success with expansion failure and no loading-popup flicker;
- playground controls for token delay, chunking, reordering, interruption, and tool latency;
- automatic P50/P95 calculation for simulated client overhead and real-model end-to-end runs.
