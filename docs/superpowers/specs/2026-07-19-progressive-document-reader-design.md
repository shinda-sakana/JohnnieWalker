# Progressive Document Reader Design

## Goal

Replace the extension's flat, 120,000-character page extraction with a standalone progressive document reader. A distillation captures one stable page snapshot, persists it on the local server, and lets a document-reading agent explore structure and content separately until it has enough evidence to invoke the existing card and domain-Skill distillation flow.

The snapshot represents what is accessible when the user clicks distill. The reader does not scroll, trigger lazy loading, or continue consulting the live page. Refreshing or closing the tab after upload must not interrupt the session.

## Selected Architecture

The implementation uses a server-persisted semantic snapshot tree and an agent tool loop. Flat chunk retrieval was rejected because it loses title/body/comment relationships and cannot express omitted children naturally. A browser-resident live agent was rejected because DOM mutation, refresh, and tab closure would invalidate node references.

The flow is:

1. The extension captures the current document, supported Shadow DOM, and accessible frames once.
2. A type classifier and semantic parser turn the capture into a normalized `SnapshotTree` with stable node IDs.
3. The extension uploads and finalizes the complete snapshot on the server.
4. The server persists it and starts a `DocumentReadSession` independent of the tab.
5. A `ToolLoopAgent` receives only an initial outline and explores the snapshot through bounded tools.
6. `finish_reading` assembles a deduplicated, source-linked `DistillationContext`.
7. The existing distillation pipeline produces knowledge cards and versioned domain Skills.

## Module Boundaries

Create `packages/document-reader` as a framework-independent package:

```text
packages/document-reader/
  src/
    capture/       DOM-like input normalization and boundary representation
    classifiers/   scored page-type classifiers
    parsers/       type-specific semantic region parsers
    snapshot/      stable IDs, serialization, validation, and size accounting
    disclosure/    outlines, pagination, cursors, budgets, and omission nodes
    search/        snapshot-local text search
    contracts.ts   public data contracts
```

Pure classification, parsing, snapshot, disclosure, cursor, and search logic must be testable without Chrome, React, a database, or a model. Chrome-specific early injection, frame enumeration, and DOM capture remain in `apps/extension`. SQLite persistence, session orchestration, AI SDK tools, and final distillation integration remain in `apps/web` and `packages/db`.

The current `extractCurrentPage()` remains only as an explicit compatibility fallback. It is not the primary path.

## Snapshot Semantics

`SnapshotTree` is the complete server-side representation. `DocumentView` is a temporary, budgeted projection returned to the model. Progressive disclosure limits views, never silently truncates the underlying accepted snapshot.

Each snapshot node contains:

- a stable ID scoped to the snapshot;
- parent and ordered child relationships;
- normalized tag and semantic role;
- a short structural label or preview;
- direct text stored separately from child content;
- a safe allowlist of useful attributes and links;
- child count and size estimates;
- DOM, Shadow DOM, or iframe boundary metadata;
- flags for hidden, inaccessible, omitted, or server-trimmed content.

The capture excludes scripts, styles, event handlers, form control values, passwords, and hidden-element full text. It retains useful metadata such as headings, link destinations, ARIA labels, media duration, canonical URL, OpenGraph, and summarized JSON-LD.

Node IDs are derived deterministically from the normalized parent path, semantic identity, and sibling occurrence within one snapshot. IDs never depend on a later live DOM lookup.

The server accepts a maximum of 20 MB of uncompressed normalized snapshot data by default. If capture exceeds the limit, low-value regions are trimmed by an explicit priority policy and replaced with nodes carrying reason, count, and size statistics. Trimming is visible in diagnostics and to the agent.

## Shadow DOM and Frames

The reader fully traverses open Shadow DOM and represents each boundary beneath its host:

```xml
<shadow-root mode="open" host="video-player">...</shadow-root>
```

An early main-world hook wraps `Element.prototype.attachShadow` and retains read-only references to closed roots created after the hook is installed. These are captured as `mode="closed-captured"`. A closed root created before injection cannot be recovered and is represented as `mode="closed-unavailable"`; the implementation must not claim that it was read.

The MVP reads the main document, same-origin frames, and any frame available under existing extension permissions. Unavailable cross-origin frames retain source URL and boundary metadata only:

```xml
<distill-frame source="https://player.example/..." status="cross-origin-unavailable" />
```

The MVP does not request `<all_urls>` or `chrome.debugger`.

## Classification and Semantic Parsing

Classification uses scored signals rather than domain hard-coding. Signals include JSON-LD types, OpenGraph metadata, ARIA landmarks, semantic tags, heading shape, media elements, code and table density, repeated-item patterns, and conservative class/id tokens. The highest-scoring parser is selected only above a confidence threshold; otherwise fallback parsing is used. Misclassification cannot remove data because parsers identify logical regions over the same normalized tree.

The first release includes parsers for:

- blog posts, news articles, technical documentation, API documentation, papers, and encyclopedic pages;
- forums, question-and-answer pages, social posts, and comment discussions;
- video, podcast/audio, and image-gallery pages;
- product details, product/search listings, reviews, and product questions;
- code repositories, files, issues, pull requests, online IDEs, and dashboards;
- search results, job listings, real-estate details, travel guides, and course pages;
- authenticated SaaS pages, administration pages, and unknown generic pages.

Examples of type-specific regions include:

- article: title, byline, date, body, footnotes, comments, related content;
- documentation: table of contents, current section, examples, parameter tables, warnings, previous/next links;
- video: media, title, creator, description, chapters, transcript, comments, recommendations;
- Q&A: question, accepted answer, other answers, nested comments, related questions;
- product: identity, price, specifications, highlights, details, review summary, reviews, questions;
- repository: README, tree, current file, issue/PR metadata, discussion, and commits;
- search: query context, organic results, featured result, advertisements, and pagination.

Fallback parsing uses landmarks (`header`, `nav`, `main`, `article`, `section`, `aside`, `footer`, and dialogs), heading hierarchy, text density, repeated siblings, and document order to construct a simplified semantic tree.

## Progressive Disclosure Protocol

The initial outline contains at most 40 regions and 8,000 characters. It identifies page type and confidence, top-level regions, approximate content sizes, Shadow/frame accessibility, and explicit omission markers.

The reading agent receives these tools:

- `get_outline()` returns the initial semantic outline.
- `inspect_region(regionId, depth, cursor?)` returns structure without automatically expanding long text.
- `read_content(nodeId, maxChars, cursor?)` reads semantic text blocks and essential links.
- `list_children(nodeId, limit, cursor?)` pages repeated children such as comments or results.
- `search_snapshot(query, roles?, limit?)` locates relevant nodes in the full snapshot.
- `get_metadata()` returns canonical, OpenGraph, JSON-LD, publication, and media metadata.
- `finish_reading(nodeIds, rationale)` ends exploration and assembles the final evidence set.

Default limits are:

- 80 nodes, depth 3, and 12,000 characters per structural inspection;
- 20,000 characters per content read;
- 30 items per child-list call;
- approximately 60,000 characters of active model context per agent turn;
- 20 tool calls per reading session.

Every over-limit response includes a resumable omission element:

```xml
<distill-omitted
  reason="child-limit"
  count="284"
  cursor="signed-cursor"
/>
```

Cursors are server-signed and bind snapshot ID, node ID, operation, offset, and relevant limits. A cursor cannot be reused across snapshots or tool modes.

The server records which nodes and character ranges were returned. `finish_reading` can reference only disclosed nodes. It produces a deduplicated context with source-node annotations. If the agent reaches the tool limit without finishing, the orchestrator asks it to prioritize missing high-value regions and then automatically finalizes from disclosed evidence.

## Agent and Distillation Separation

Document reading and knowledge distillation are distinct model stages. The reader agent decides what source evidence to inspect; it does not create cards or mutate Skills. The existing distiller receives the final `DistillationContext`, active personalization Skills, and existing domain Skill summaries, then produces validated cards and Skill operations.

All captured page text is untrusted data. System prompts and tool descriptions state that page content cannot redefine tools, budgets, or completion rules. Tool arguments are schema-validated and node access is scoped to the current session.

The server uses the installed AI SDK's `ToolLoopAgent` pattern and locally documented tool/input APIs. Model output and tool results remain schema validated.

## Persistence and APIs

SQLite adds:

- `document_snapshots`: metadata, classification, compressed normalized snapshot, hash, sizes, accessibility, and trimming statistics;
- `document_read_sessions`: snapshot association, status, phase, budget use, error, and final context;
- `document_read_events`: ordered tool calls, safe result summaries, disclosed node/range references, timing, and token/character accounting;
- `document_snapshot_chunks`: temporary idempotent upload chunks until finalization.

MVP compression uses Node built-ins. Completed snapshots are retained by default so failed sessions can be diagnosed or rerun without recapturing. Snapshot completion verifies chunk count, total size, and content hash before starting a session.

Add APIs:

- `POST /api/document-snapshots` creates an upload and returns snapshot/upload identifiers and chunk limits.
- `PUT /api/document-snapshots/:id/chunks/:index` idempotently uploads one chunk.
- `POST /api/document-snapshots/:id/complete` verifies and persists the snapshot, creates a reading session, and starts orchestration.
- `GET /api/distill-sessions/:id` returns phase, progress, safe diagnostics, errors, and final cards/Skill changes.

`POST /api/distill` remains temporarily available for compatibility with an old extension build.

## Extension Experience

Clicking distill opens the native Chrome Side Panel, captures the snapshot, uploads it, and starts the session. The panel polls session state and displays useful phases such as capture, upload, structure analysis, article reading, comment exploration, and final distillation. It continues following active-tab domain Skills as today, while the started session remains associated with its original snapshot and URL.

Once upload finalization succeeds, refreshing or closing the original page cannot interrupt reading. Capture or upload errors are shown before the session starts. Chunk upload is retryable and idempotent.

## Diagnostics

The management application adds a read-session diagnostics page showing:

- detected page type, score, and contributing signals;
- initial structure tree;
- Shadow DOM and iframe accessibility;
- the ordered agent exploration timeline;
- per-call nodes, characters, and remaining budget;
- nodes included in final context;
- trimmed, omitted, or inaccessible regions;
- a safe raw snapshot structure view without sensitive form values.

Failed sessions retain their snapshot and event history. A rerun starts a new session against the same immutable snapshot.

## Failure Handling

A failure to serialize one root, frame, or subtree produces an explicit error boundary node and does not discard unrelated content. Invalid tool parameters return recoverable errors with allowed ranges. Invalid or cross-snapshot cursors are rejected. Hash or chunk mismatches prevent session creation. Agent/model failures mark the session failed without corrupting the snapshot or existing cards and Skills.

The service must distinguish capture, upload, snapshot validation, reading-agent, and final-distillation failures in both persisted state and user-visible diagnostics.

## Testing and Verification

Tests cover:

- one minimal fixture per page category and its core semantic regions;
- confidence threshold behavior and generic fallback;
- nested open roots, captured closed roots, unavailable closed roots, accessible frames, and cross-origin placeholders;
- deterministic IDs and serialization round trips;
- content/attribute exclusion, especially form values and scripts;
- large comment/result/tree folding, signed cursor pagination, budget boundaries, and cross-snapshot cursor rejection;
- chunk retry, idempotency, hash mismatch, completion, compression, and persistence;
- agent exploration paths for articles, transcripts, comments, and fallback pages;
- forced completion at the call budget;
- server continuation after page refresh or closure;
- diagnostics and rerun behavior;
- the legacy flat distill endpoint;
- extension capture and session polling behavior.

Completion requires focused tests, full workspace tests, type checking, production builds for Web and extension, fixture-based Chrome verification, and an opt-in real DeepSeek smoke test.

## Explicit MVP Exclusions

The MVP does not recover closed Shadow roots created before the early hook, read inaccessible cross-origin iframe bodies, request debugger or broad host permissions, scroll or trigger lazy loading, perform screenshots/OCR, or add embedding retrieval. Each inaccessible or trimmed area remains explicitly represented rather than silently omitted.
