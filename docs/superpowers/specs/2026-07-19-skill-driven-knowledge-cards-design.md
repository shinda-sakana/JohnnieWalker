# Skill-Driven Knowledge Cards Design

## Context

Knowledge cards are currently emitted directly by the page distillation request and remain tied to its job. This mixes two responsibilities: extracting reusable domain knowledge into Knowledge Skills, and presenting synthesized cards to the user. It also prevents cards from being reconciled globally when a Knowledge Skill changes.

This design makes Knowledge Skills the only source of truth for knowledge-card content. Page distillation produces Skill changes only. A durable asynchronous pipeline reacts to those changes, retrieves similar cards with local vector search, and creates or revises cards. The same work also adds card feedback controls, preference-aware extraction, a domain filter for Knowledge Skills, reliable preview scrolling, and a destructive data-reset control.

## Goals

- Make page distillation responsible only for creating or revising Knowledge Skills.
- Generate and revise cards exclusively in response to persisted Knowledge Skill changes.
- Reconcile cards against all Knowledge Skills without restricting retrieval by domain.
- Preserve card identity and feedback while recording every content revision.
- Use local vector storage and configurable similarity matching.
- Derive preference Skills from likes and dislikes, then use every enabled preference Skill to guide card extraction.
- Process Skill changes asynchronously, one Skill per worker iteration, and notify the admin UI over SSE.
- Add domain filtering to Knowledge Skills and fix clipped package previews.
- Allow users to erase all persisted business data while retaining settings and API credentials.

## Non-goals

- Card generation from raw page content.
- Treating favorites as preference-training signals.
- Guaranteeing delivery of every SSE event; the database remains the source of truth.
- Introducing a separate hosted vector database.
- Requiring a long-running HTTP request while cards are updated.

## Architecture

The system has two independent pipelines:

```text
page snapshot -> distill session -> Knowledge Skill mutations -> durable queue
                                                               |
                                                               v
                                            asynchronous card worker
                                                               |
                         embeddings -> similar-card retrieval -> reconcile cards
                                                               |
                                                               v
                                                  SSE refresh notification
```

The distillation session succeeds when its Skill mutations and corresponding queue writes commit. It neither produces cards nor waits for card processing.

The card worker runs inside the current long-lived Next.js process. Its queue is persisted in SQLite, so work survives restarts. If the product later runs in a serverless environment, the same consumer entry point can be invoked by a scheduler or a dedicated worker without changing queue semantics.

## Local RAG

Use `sqlite-vec` with the existing `better-sqlite3` database. Embeddings are generated through the configured model provider using AI SDK embedding APIs; storage and retrieval remain local. This avoids operating a second persistence layer and permits direct cosine-distance filtering in SQLite.

The default similarity value is `0.82`, translated to a cosine-distance condition of `distance <= 1 - threshold`. The default candidate count is Top-K `5`. Both values are editable in Settings. The embedding model identifier and vector dimension are stored with each index generation. A model or dimension change marks affected vectors stale and schedules gradual re-indexing.

Knowledge Skill files are split deterministically. Each chunk has stable source metadata containing Skill ID, Skill version ID, path, chunk index, content hash, embedding model, and dimension. Cards also have a canonical embeddable representation so changed Skill chunks can retrieve globally similar cards.

`sqlite-vec` is pre-v1, so its adapter is kept behind a small repository interface and covered by integration tests. This limits replacement cost if its API changes.

## Durable Skill Queue

`knowledge_skill_queue` contains one logical task per Skill:

- `skill_id`, unique
- `target_version_id`, nullable for deletion
- `operation`: `upsert` or `delete`
- `status`: `pending`, `processing`, or `retry_wait`
- `generation`
- `attempts`, `next_attempt_at`, and `last_error`
- lease and timestamp fields

Creating, revising, or deleting a Knowledge Skill writes or updates its queue row in the same database transaction. Repeated changes are coalesced by Skill ID: the target becomes the newest version and `generation` increments.

There is one logical consumer. Each iteration leases and processes one Skill. On success, it deletes the queue row only if the row still has the leased generation. If another change arrived while processing, the row returns to `pending` and the newest generation is processed later. Failures enter `retry_wait` with capped exponential backoff and remain visible in the admin UI. Expired processing leases return to `pending` after restart or worker recovery.

Deleting a Skill also creates a queue task. The worker revises cards that retain support from other Skills and archives cards that no longer have a knowledge source; it does not hard-delete them.

## Card Reconciliation

One worker iteration performs the following steps:

1. Lease one eligible Skill task and load its target version.
2. Deterministically update or remove that Skill's vector chunks.
3. Retrieve globally similar card candidates using the configured threshold and Top-K.
4. Load all enabled preference Skills.
5. Ask the model for structured decisions: revise a candidate, create a card, archive an unsupported card, or make no change.
6. Commit card versions, source relationships, vector changes, and queue completion atomically.
7. Publish a knowledge-card event and begin the next eligible iteration.

Preference Skills may change emphasis, level of detail, and presentation, but must not override facts in the Knowledge Skills.

## Card Data Model and History

The stable card record owns identity and user state: card ID, current version ID, like/dislike state, favorite state, archive state, and timestamps.

`knowledge_card_versions` stores immutable content snapshots:

- parent version and card IDs
- title, summary, key points, tags, and source context
- change reason and creation time

`knowledge_card_skill_sources` records the many-to-many relationship between a card version and the Skill versions that support it. Updating a card creates a version and switches its current-version pointer; its ID and all feedback remain unchanged.

Existing cards are preserved during migration. Each receives an initial version. The legacy job relationship is retained as provenance but is no longer required for new cards. Existing cards acquire Skill provenance when later reconciled.

## Feedback and Preference Skills

Cards expose three independent controls: like, dislike, and favorite. Like and dislike are mutually exclusive. Favorite is organizational only and never trains preferences.

The existing automatic-review setting and interval continue to batch unconsumed feedback. Preference review consumes only new like/dislike events. It loads every enabled preference Skill and asks the model to revise the appropriate Skill or create a new one; it no longer assumes the first preference Skill is the only target.

All enabled preference Skills are supplied to card reconciliation. Card content revisions never reset feedback.

## SSE and Admin Refresh

The admin UI subscribes to a global `/api/knowledge-cards/events` stream. Events are small invalidation notifications rather than authoritative card payloads:

- `queue.changed`
- `card.created`
- `card.updated`
- `card.archived`
- `queue.drained`

The UI refetches affected resources after an event. Heartbeats and periodic snapshots follow the existing distillation-session SSE pattern. Reconnection triggers a full refresh, so missed events do not corrupt client state.

The cards page shows a compact processing summary: pending count, current Skill, and retry count. Live updates preserve filters, expanded cards, and scroll position.

## Knowledge Skills Domain Filter

The Knowledge Skills page reuses the read-session domain-pill interaction:

- `All domains` is selected by default.
- Selecting a domain shows only matching Skills.
- If the selected Skill falls outside the filter, the first matching Skill becomes selected.
- `domain` and `skill` are preserved in URL query parameters.

## Preview Scrolling

`.package-workspace` must not clip its contents with `overflow: hidden`. Grid children receive `min-height: 0` and `min-width: 0` where needed. The document preview is the sole vertical scrolling container for its content, while a long file sidebar scrolls independently. Layout tests cover these constraints, followed by real-browser wheel verification when an in-app browser is available.

## Settings and Data Reset

Settings add controls for card similarity threshold and Top-K.

A clearly marked dangerous action, **Clear all data**, erases all persisted business data, including:

- cards, versions, provenance, favorites, likes, and dislikes
- Knowledge Skills, versions, embeddings, and queued work
- preference Skills, versions, and review history
- distillation sessions, agent messages, tool events, runs, and jobs
- pages, document snapshots, and uploaded chunks

It explicitly preserves every settings value, API keys, and model-provider configuration. The confirmation dialog requires typing `CLEAR ALL DATA`.

Execution pauses the card consumer, clears business tables in one transaction, resets in-memory event state, resumes the consumer, and publishes invalidations so open admin pages refresh. The endpoint is server-side and must not accept a caller-supplied table list.

## Migration and Recovery

Database migration is idempotent:

- create queue, version, provenance, and embedding structures
- add current-version and archive state to cards
- create an initial version for every legacy card exactly once
- relax the legacy job dependency for newly created cards
- enqueue each existing Knowledge Skill once to build its index asynchronously

Existing feedback is retained. Only unconsumed like/dislike events participate in future preference reviews. Queue recovery and version creation use uniqueness constraints and transactions to prevent duplicates across restarts.

## Testing

- Database tests cover migration, coalescing, leases, generation changes, retries, card history, preserved feedback, and atomic reset.
- Retrieval tests cover threshold conversion, Top-K, global cross-domain candidates, model/dimension invalidation, and deterministic chunks.
- Service tests prove distillation returns only Skill operations and atomically enqueues their changes.
- Worker tests cover create/revise/archive/no-op decisions, all enabled preferences, failure recovery, and restart recovery.
- SSE tests cover invalidation, heartbeat, reconnect refresh, and cleanup.
- UI tests cover feedback controls, queue status, domain/query synchronization, typed reset confirmation, and preview overflow rules.

## References

- sqlite-vec Node integration: https://alexgarcia.xyz/sqlite-vec/js.html
- sqlite-vec distance functions: https://alexgarcia.xyz/sqlite-vec/api-reference.html
- sqlite-vec versioning policy: https://alexgarcia.xyz/sqlite-vec/versioning.html
- AI SDK embeddings: https://ai-sdk.dev/docs/ai-sdk-core/embeddings
