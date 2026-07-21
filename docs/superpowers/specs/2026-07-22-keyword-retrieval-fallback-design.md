# Keyword Retrieval Fallback Design

## Goal

Keep Skill-driven knowledge-card reconciliation operational when the configured model provider has no embedding endpoint.

## Retrieval strategy

The model gateway exposes whether an embedding model is configured. When configured, the worker retains the existing vector indexing, similarity threshold, and top-K retrieval path. When absent, the gateway generates a small structured list of retrieval terms from the changed Skill. The database ranks current cards and chunks from all other current Skills using deterministic case-insensitive keyword coverage and returns the same candidate shapes consumed by reconciliation.

Keyword fallback does not write fake vectors. Cards created without embeddings remain searchable through their current title, summary, key points, and tags. Existing vector metadata is left intact so switching back to an embedding model can rebuild indexes normally.

## Worker and queue behavior

The worker selects one strategy per leased Skill. Both paths preserve candidate restrictions and source validation. A retry timer wakes the worker at the earliest `nextAttemptAt`; new Skill changes still wake it immediately. Stopping the worker clears this timer.

## Configuration

`DEEPSEEK_EMBEDDING_MODEL` remains the explicit opt-in for OpenAI-compatible embedding endpoints. No DeepSeek embedding model is invented: an empty value selects keyword fallback. The public settings response may report the active retrieval mode without exposing secrets.

## Tests

Tests cover vector selection, model-generated keyword fallback, cross-domain card and Skill retrieval, card creation without a vector, retry timer wake-up, timer cleanup, and existing provenance/security behavior.
