# React Live Tree Recovery Design

## Problem

The extension initializes a three-level live document tree at `document_idle`. React applications such as Feishu can replace or reorder the editor subtree after that capture. Mutation patches can only update nodes that still map into the captured tree, so a replaced ancestor leaves the stored DOM paths stale. Caret lookup then fails before the completion request is sent, causing a `prediction-failed` close-and-retry loop. Separately, an empty model-generated knowledge search term list currently aborts preparation even though knowledge is optional.

## Required behavior

- Each tab continues to own exactly one live tree.
- Normal DOM changes update that tree incrementally.
- Caret lookup first flushes pending mutations and attempts the existing progressive path expansion.
- If lookup still fails, the client waits for the next animation frame, captures the current DOM again, and replaces the contents/version of the same tab tree rather than creating a second tree.
- Caret lookup is retried once against the refreshed tree. Completion preparation starts only after this succeeds.
- A second failure is surfaced as a stable document-structure preparation error; it must not create an automatic popup flashing loop.
- Empty completion retrieval terms mean zero knowledge matches. They do not abort completion generation.

## Data flow

1. Focus or selection change schedules prediction.
2. The controller shows the document-structure preparation state.
3. The live-tree client flushes observer patches and locates the caret.
4. On failure, it waits one rendering frame, performs a fresh three-level capture, sends a replace-in-place message for the existing navigation key, rebinds its observer to the refreshed state, and retries progressive disclosure.
5. Once caret and disclosure are ready, the server generates retrieval terms and loads matching knowledge.
6. Empty terms produce an empty knowledge set; otherwise matching proceeds normally.
7. Completion streaming begins only after context preparation finishes.

## Error handling and diagnostics

Diagnostics record the original locator path, tree version, refresh start/completion, refreshed node count, and second lookup result. Refresh is limited to once per prediction attempt. A failed second lookup remains in a non-selectable document-analysis error state until the anchor changes instead of repeatedly opening and closing the popup.

## Testing

- A live-tree client test simulates an initial stale tree followed by a React-style subtree replacement and proves that replace-in-place enables the second caret lookup.
- A test proves refresh occurs at most once and a persistent miss returns a structured failure.
- A server context-preparation test proves empty completion terms yield no knowledge sources and completion streaming still starts.
- Existing live-tree, completion controller, stream service, extension build, and type checks remain green.
