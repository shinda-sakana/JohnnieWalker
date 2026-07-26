# Sparse DOM Path Preservation Design

## Problem

The live document tree stores children in a compact `childIds` array and recomputes every node's `domPath` from that array position. Lazy disclosure can insert only one deep DOM child, such as child 669. The compact array stores it at position 0, so recomputation changes its real path from `[..., 669]` to `[..., 0]`. Caret lookup then cannot match the browser DOM path and completion repeatedly fails before reaching the server.

## Design

Each live-tree node will retain its real index within its DOM parent's capturable children as `domChildIndex`. Root has no child index. `domPath` remains the public lookup path, but recomputation appends each child's `domChildIndex` rather than its position in `childIds`.

`childIds` continues to contain only disclosed children and remains ordered by `domChildIndex`. Lazy insertion supplies the requested DOM index. Full capture supplies each child's capture index. Moves update the moved node's DOM index. Existing callers that insert without an explicit DOM index retain compact-array behavior for compatibility.

This preserves one tree per tab and allows sparse disclosure without materializing hundreds of irrelevant siblings.

## Data Flow

1. Initial three-level capture builds nodes with their real child indexes.
2. Caret lookup obtains a filtered DOM path from the live page.
3. Lazy expansion inserts only the missing branch with its real child index.
4. Tree recomputation derives stable paths from retained indexes.
5. Caret lookup matches the newly disclosed node and proceeds to context and knowledge preparation.

## Error Handling

Duplicate indexes under one parent are resolved deterministically by replacing the previously disclosed node at that index. Invalid negative indexes are rejected by the shared contract. Tree refresh reconstructs indexes from the latest capture.

## Verification

- A sparse child inserted at DOM index 669 keeps path `[..., 669]`.
- Nested sparse insertions preserve every path segment.
- Caret lookup succeeds after lazy expansion of a sparse branch.
- Existing compact insert, move, remove, disclosure, extension, and type-check suites remain green.

## Scope

The change is limited to live-tree contracts, tree mutation/path recomputation, extension lazy expansion, and tests. Popup behavior, retry policy, knowledge matching, and model generation are unchanged.
