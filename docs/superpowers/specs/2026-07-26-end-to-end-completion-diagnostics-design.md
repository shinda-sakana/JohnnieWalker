# End-to-End Completion Diagnostics Design

## Goal

Make one local text log sufficient to reconstruct every document-completion request from page structure preparation through knowledge matching and streamed generation.

## Correlation

Every prediction owns one extension `requestId`. The extension includes that value as `diagnosticRequestId` in the completion stream request. All extension and server records include that identifier; records also include the existing `sessionId` and `requestFamilyId` when available. The diagnostics ingestion boundary adds `pageUrl`, `tabId`, and `frameId` for extension-originated entries.

## Required stages

The extension records live-tree initialization start/completion/failure, captured node count and tree version, mutation flush patch count, caret lookup, refresh start/completion, disclosure readiness, transport start, every preparation transition, stream preview/terminal/completion, abort/failure, and popup close cause.

The server records stream receipt, document validation, retrieval-term generation start/completion, term count, available Skill count, matched Skill IDs and version IDs, knowledge preparation completion, generation start, first append, each candidate terminal/error, phase completion, request abort/failure, and final duration.

## Privacy and reliability

Diagnostics contain identifiers, paths, counts, versions, stages, durations, and error messages only. They never contain page text, caret text, retrieval term values, prompts, generated candidate text, or knowledge file contents. Logging is best-effort and cannot fail, delay, or alter completion behavior. Existing rotation at 10 MiB remains in place.

## Verification

Tests assert sanitization and correlation fields, live-tree lifecycle coverage, knowledge preparation coverage for both matches and empty terms, and generation terminal/failure coverage. An integration-style stream test must produce an ordered timeline containing structure, knowledge, and generation stages under one `diagnosticRequestId`.
