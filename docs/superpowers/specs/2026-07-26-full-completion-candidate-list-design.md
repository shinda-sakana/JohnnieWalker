# Full Completion Candidate List Design

## Goal

Replace branch-by-branch disclosure in the completion popup with a list of every complete recommendation reachable from the current trie node. Keep the trie as the source of truth for matching, pruning, merging, and expansion.

## Candidate derivation

Add a pure trie operation that enumerates every terminal path reachable from the current node. Each result identifies the complete remaining text and the terminal path needed to select it. Sort results by remaining text length in descending order, with the original model rank as the stable tie-breaker. Do not impose a display limit.

The popup and session state consume these complete-path results instead of compressed edges. The original candidate array is not retained as a second source of truth.

## Interaction

The popup displays every complete remaining recommendation. Number shortcuts `1`, `2`, and `3` select the first three rows. Arrow keys traverse every row and Enter confirms the highlighted row. Pointer selection follows the same confirmation path.

Confirming a row inserts its complete remaining text in one editor transaction. After a successful insertion, the trie is pruned to the selected terminal and a prediction request is scheduled immediately to extend recommendations from the new caret context.

## Manual input and lifecycle

Manual input continues to consume the trie locally. Matching input advances the current trie node and refreshes the list of complete paths without requesting while the remaining tree is sufficient. Reaching a point that requires expansion uses the existing expansion flow. A mismatch, including input against an empty trie, clears the tree and schedules a new prediction after the existing one-second idle delay.

Caret relocation still clears the trie. Loading presentation, request cancellation, stale-response rejection, retry backoff, IME composition handling, and editor adapters remain unchanged.

## Component boundaries

- `trie.ts` owns complete-path enumeration, ordering, and selection/pruning.
- `session.ts` translates complete candidates into render effects and insertion effects while retaining current request-state behavior.
- `popup.ts` renders complete candidates and preserves unrestricted arrow navigation plus the first three numeric shortcuts.
- `controller.ts` continues to execute insertion transactions and prediction effects without deriving trie paths itself.

## Verification

Automated tests cover:

- enumeration of terminal paths from root and consumed subtrees;
- longest-first ordering and stable rank tie-breaking;
- displaying all complete candidates;
- numeric selection for the first three rows and arrow traversal beyond them;
- insertion of the entire remaining candidate;
- trie pruning and immediate expansion after selection;
- matching manual input narrowing the displayed candidates;
- mismatch retaining the one-second reprediction behavior;
- IME and editor-adapter regressions through the existing extension suite.

The extension test suite, typecheck, and production build must pass before completion.
