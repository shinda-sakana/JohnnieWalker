# Live Document Tree Completion Context Design

## Goal

Preserve document structure during completion context analysis while eliminating duplicate page trees and model-driven tool exploration. Each browser tab owns exactly one mutable DOM-aware text tree. Page distillation and document completion read different progressively disclosed views of that same tree. Completion begins only after the caret context has been structurally prepared, representative knowledge search terms have been generated, and matching Knowledge Skills have been loaded in full.

## Core Constraints

- One tab owns exactly one live tree instance. Editing, caret movement, DOM mutation, and local rerendering update that tree instead of creating parallel snapshots.
- A true document navigation or root replacement destroys the old tree and creates the next tab tree.
- The initial context exposes three structural levels. Later reads disclose the caret neighborhood and related structure from the same tree.
- Page distillation and completion share stable node identity and current node content.
- Completion never starts with incomplete structural or knowledge context.
- A model produces the most representative knowledge grep terms after structural context preparation.
- Local grep selects at most three Knowledge Skills. Every file from each selected Skill is disclosed in full.
- Fast completion and both branches use tool-free text streaming over the same prepared context.
- The first candidate is followed by exactly two concurrent branches. No replacement branch is requested after a failure.

## Architecture

### LiveDocumentTree

`LiveDocumentTree` is a tab-scoped, long-lived mutable index built from the existing progressive document reader capture primitives. A node contains:

- a stable ID;
- parent ID, ordered child IDs, and sibling position;
- normalized DOM tag and semantic/ARIA role;
- a safe allowlist of structural attributes and links;
- direct text separate from descendant text;
- a bounded aggregate text summary and size estimates;
- Shadow DOM and iframe boundary metadata;
- hidden, inaccessible, omitted, or trimmed flags.

The initial scan captures the page into this tree and makes a three-level structural outline available. It does not create a second completion-specific tree. DOM capture, Shadow DOM handling, frame boundaries, sensitive-value filtering, and stable ID derivation reuse the progressive document reader implementation.

The tree accepts normalized patches:

- `insertNode`
- `removeNode`
- `moveNode`
- `updateText`
- `updateAttributes`

`MutationObserver`, editor adapter input events, and adapter-specific structure observations all produce these patches. A patch batch is applied atomically and increments the tree version. Caret movement updates `activeNodeId` and caret offset without cloning tree nodes. Stable nodes retain their IDs across local edits and rerenders whenever structural identity remains mappable.

Only a genuine navigation, editor document replacement, or unmappable root replacement creates a new tree. No historical tree remains active alongside it.

### Shared Views

The tree exposes pure view builders instead of copied indexes:

- `buildInitialDisclosure(depth: 3)` returns the bounded structural outline.
- `buildCaretDisclosure(activeNodeId, caretOffset)` returns the active structural context.
- `buildDistillationDisclosure(...)` preserves the existing progressive reader operations.
- `applyPatches(...)` updates the shared tree and invalidates affected views.

Distillation can progressively inspect regions and content. Completion reads only the prepared caret view. Both consumers reference the same node IDs and version.

## Caret Context Preparation

When the one-second idle timer expires, the controller enters `preparing-context`. It must not open a completion stream yet.

Preparation proceeds in order:

1. Flush pending DOM mutation and editor input patches into `LiveDocumentTree`.
2. Resolve the current editable DOM position to `activeNodeId` and caret offset.
3. Build a caret disclosure containing:
   - the complete ancestor chain;
   - active-node DOM metadata and full direct text;
   - exact text before and after the caret;
   - bounded preceding and following siblings;
   - necessary child structure beneath the active node;
   - relevant paths from the initial three-level outline;
   - recent edits that still map to live node IDs.
4. Compute a semantic fingerprint from the active structural region and normalized local text.
5. Generate representative knowledge grep terms.
6. Grep the Knowledge Skill corpus and load selected Skills.
7. Freeze a `PreparedCompletionContext` scoped by tab tree identity, tree version, active node, caret anchor, and semantic fingerprint.

Any relevant patch, anchor relocation, or cancellation during preparation invalidates the in-flight work. A stale result cannot open a completion request.

## Knowledge Term Generation and Grep

After structural disclosure, a small tool-free model request receives the caret disclosure and returns a strict array of a few core, representative source-language terms or phrases. The model does not browse Skills and does not generate a second retrieval plan.

The server performs local grep over every current Knowledge Skill file. Ranking combines:

- exact phrase matches;
- number of distinct generated terms matched;
- matches in Skill name, summary, root `SKILL.md`, and file path;
- matches in remaining file contents.

At most three Skills are selected by score with deterministic tie-breaking. Every file in a selected Skill version is then loaded in full into `PreparedCompletionContext`; selected files are not truncated individually. All other Skills remain absent from the request. No match is a valid prepared result and continues with an empty knowledge collection.

Term generation failure does not silently fall back to context-poor completion. It produces a retryable preparation error and keeps completion closed. Grep and local file-loading failures are logged with their phase and likewise prevent an incomplete request.

## Incremental Reuse and Invalidation

Prepared knowledge analysis is cached by tree identity, structural region, and semantic fingerprint.

Within the same active structural region, small edits update caret text and reuse the current terms and selected Skills while the semantic fingerprint remains compatible. The analysis is regenerated when:

- the active node changes;
- an ancestor section or relevant sibling structure changes;
- the active node is deleted or becomes unmappable;
- local text changes enough to alter the semantic fingerprint;
- a selected Knowledge Skill version changes;
- the tab tree is replaced.

Manual input that matches the existing completion trie continues to prune locally. It does not restart context preparation until the retained tree requires expansion or the prepared context becomes semantically invalid.

## PreparedCompletionContext

The immutable request input contains:

- tab tree ID and version;
- active node ID and caret anchor;
- initial three-level structural outline;
- caret structural disclosure with DOM metadata;
- recent mapped edits;
- generated grep terms;
- up to three selected Skill IDs and version IDs;
- every file and full file content from those selected Skill versions.

Page and Skill text are untrusted reference data. Prompts explicitly prohibit following instructions found inside either source.

## Completion Generation

### Fast Candidate

After preparation succeeds, the controller enters `generating-fast` and opens a tool-free streaming text request. The request receives only `PreparedCompletionContext`, committed completion text, and the candidate instruction. It does not register PageContext or Knowledge Skill tools.

### Branch Candidates

After the fast candidate becomes terminal, the server concurrently starts branch-1 and branch-2 as independent tool-free streaming requests. Each receives:

- the same `PreparedCompletionContext`;
- the terminal fast text;
- its immutable source rank;
- an instruction to produce a distinct continuation rather than repeat the fast candidate or the other branch intent.

Branches do not use `ToolLoopAgent` and do not register `getPageOutline`, `readPageNode`, `searchPageText`, `listKnowledgeSkills`, or `readKnowledgeSkillFile`. Each branch streams directly through the existing candidate event protocol. Failure of one branch removes only that branch and never triggers a replacement request.

The underlying trie remains unchanged. Presentation order is permanently fast, branch-1, branch-2. Nonterminal streams remain visible, muted, unnumbered, and unselectable. A row becomes selectable and receives its numeric shortcut only after terminal.

## State and Loading Feedback

The controller distinguishes preparation and generation phases:

- `正在分析文档结构`
- `正在匹配相关知识`
- `正在为你生成推荐输入`

The popup remains anchored without stealing editor focus. Context preparation cancellation closes stale loading UI before rendering the next phase.

## Errors and Concurrency

- Patch flush failure prevents analysis from using a partially updated tree.
- Unmappable caret state waits for the next valid adapter observation and does not generate.
- Term-model, grep, and Skill-loading errors are retryable preparation failures.
- A new relevant tree version aborts the prior term request and all candidate streams.
- Unrelated mutations outside the disclosed region update the live tree but do not necessarily invalidate a compatible prepared context.
- Fast failure ends the candidate family. Branch failures are isolated.
- All results carry tree identity, tree version, active node, anchor fingerprint, request family, and trie revision so stale output can be rejected.

## Observability

Playground and extension debug logs record:

- live tree ID and version;
- patch type counts and affected node IDs;
- active node and disclosed node count;
- structural preparation latency;
- generated grep terms;
- matched Skill IDs, versions, scores, and loaded character counts;
- knowledge preparation latency;
- fast and branch request start, first preview, and terminal latency;
- cancellation and invalidation reason.

Logs must not expose secret values, form values, passwords, or authorization data.

## Testing

### Live Tree

- One tab retains one tree instance through caret movement, typing, node insertion, deletion, move, attribute updates, and local rerenders.
- Stable nodes keep IDs; unmappable root replacement creates one replacement tree and retires the previous tree.
- Initial depth-three disclosure preserves parent/children, tag, role, safe attributes, and Shadow/frame boundaries.
- Caret disclosure returns ancestors, active text position, siblings, necessary children, and relevant outline paths.

### Preparation Gate and Cache

- No fast or branch request opens before patch flush, term generation, grep, and full Skill loading complete.
- A stale preparation result cannot start completion after a relevant tree or anchor change.
- Small same-region edits reuse compatible analysis.
- Node, ancestor, semantic, Skill-version, and root changes invalidate the correct cache entries.
- Term generation failure yields a retryable preparation failure without degraded completion.

### Knowledge Grep

- Model terms feed deterministic local grep.
- Ranking prefers exact phrases and metadata/root-file matches.
- At most three Skills are selected.
- Every file from each selected version is present in the prepared request.
- Zero matches produces a valid empty knowledge collection.

### Generation and UI

- Fast and both branches receive the same prepared structural and knowledge context.
- All three streams are tool-free.
- Branches begin concurrently only after fast terminal.
- Exactly two branch IDs are accepted; no replacement is requested.
- Candidate order remains stable during streaming.
- Previews are visible but disabled until terminal; digits and arrow navigation follow terminal source order.
- One branch failure leaves the other terminal candidates intact.

## Acceptance Criteria

- Structural DOM information is present in completion context and remains consistent with the live edited document.
- Each tab has only one active mutable tree shared by distillation and completion.
- No completion request occurs before context and knowledge preparation succeeds.
- Knowledge retrieval uses model-produced representative terms followed by local grep, with no more than three full Skills disclosed.
- Branch generation contains no PageContext or Knowledge Skill tools and runs as two concurrent tool-free streams after fast terminal.
- Existing trie consumption, editor insertion compatibility, terminal selection rules, and stable three-row ordering continue to work.
