# React-Stable Caret Anchor Design

## Problem

Feishu replaces editor leaf nodes during React rendering. Two failures remain after sparse DOM indexes were preserved:

- queued mutation patches can reference nodes removed earlier by the same render, causing `Live tree node not found` and aborting context preparation;
- an exact caret text-node path can disappear between selection capture and tree lookup, even though a stable structural ancestor remains available.

Exact leaf identity is therefore not a reliable completion prerequisite on React editors.

## Design

### Recover stale mutation batches

`flush()` keeps strict live-tree patch validation. If applying a queued patch batch fails because it references a missing node, the client captures the current DOM and replaces the document contents within the existing tab tree identity. It then recreates the observer and continues context preparation. Other patch failures remain visible and fail normally.

### Resolve a stable structural anchor

Caret lookup first attempts the exact DOM path, including lazy expansion and one render-aware recapture. If the exact leaf remains absent, it selects the deepest disclosed node whose `domPath` is a prefix of the live caret path. This is a structural fallback, not a generic context fallback.

The structural node supplies ancestors, siblings, children, and semantic region identity. The adapter's current `before` and `after` values replace the disclosure's caret text so text remains exact even when the leaf was remounted. A structural anchor is accepted only when the adapter still reports the same fingerprint after disclosure.

## Data Flow

1. Flush queued mutations.
2. On a missing-node patch error, recapture into the same tree and restart observation.
3. Read the current caret DOM path and attempt exact lookup/expansion.
4. After recapture, choose the deepest stable prefix only if exact lookup still fails.
5. Build structural disclosures around that node.
6. Overlay real-time adapter `before` and `after` text.
7. Revalidate the editor fingerprint, then start knowledge preparation and completion.

## Diagnostics

Log `tree-flush-recovered` with the previous version and refreshed node count. Log caret mapping mode as `exact` or `ancestor`, plus target depth and matched depth. No document text is added to diagnostics.

## Verification

- A stale patch batch triggers one same-tree recapture rather than request failure.
- Unrelated patch errors still propagate.
- A remounted leaf resolves to the deepest existing structural ancestor.
- Exact leaf lookup remains preferred.
- Caret disclosure uses live adapter text while retaining tree structure.
- Fingerprint changes still cancel the request before transport.

## Scope

The change affects the extension live-tree client, completion context assembly, diagnostics, and tests. Tree contracts, retry timing, popup behavior, knowledge matching, and generation are unchanged.
