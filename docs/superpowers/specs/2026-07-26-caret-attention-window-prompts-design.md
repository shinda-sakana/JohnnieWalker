# Caret Attention Window Prompt Design

## Goal

Make both knowledge retrieval and recommendation generation follow the user's current writing direction at the caret. A topic change near the caret must outweigh a longer, older topic elsewhere in the document.

The retrieval and recommendation prompts share one serialized attention window, but retain separate task instructions. Language about the “most central” or “most representative” content applies only to retrieval-term selection and must never appear in the recommendation instruction.

## Attention window

Build a deterministic prompt projection from the existing `CompletionDocumentContext`. The projection is ordered by structural proximity first and text distance second:

1. `caret-focus` — highest priority. Include the live text immediately before and after the caret plus the active node text. This is the primary source of the current writing direction.
2. `structural-neighborhood` — high priority. Include the heading/ancestor path and preceding, following, and child nodes surrounding the active node.
3. `nearby-context` — medium priority. Include remaining disclosed nodes that are structurally close, preserving their document order and respecting a bounded text budget.
4. `document-background` — low priority. Include the remaining initial disclosure only as background for terminology, tone, consistency, and disambiguation.

Every layer is wrapped in a named XML-like tag and carries an explicit priority label. Text within the tags remains untrusted reference data. The projection reuses the existing per-tab live tree and does not introduce another document tree or another scan.

Within each layer, keep structural ordering. When a layer exceeds its budget, retain content nearest the caret before more distant content. Avoid duplicating a node in multiple layers where practical; the caret text may overlap the active node because it conveys the exact live insertion position.

## Retrieval-term prompt

The retrieval prompt asks for one to six concise literal search terms for the topic the user is most likely to continue at the caret.

- “Central” and “representative” describe the quality of the selected retrieval terms for the local continuation topic, not a summary of the full document.
- `caret-focus` is the primary evidence.
- Structural neighborhood may refine entities, scope, and terminology.
- Nearby and background content may disambiguate the current topic but must not independently introduce an old topic.
- A clear topic transition at the caret overrides a historically dominant topic.

The response contract remains strict JSON: `{"terms":["..."]}`.

## Recommendation prompt

The recommendation prompt asks only for a natural continuation at the caret.

- Do not use “central,” “representative,” “summarize,” or equivalent document-level selection language.
- Follow `caret-focus` first, then structural neighborhood.
- Treat nearby and background content as supporting consistency context, not as the writing target.
- If the caret text establishes a new topic, continue that new topic rather than returning to an older topic.
- Matched Knowledge Skills can improve facts and specificity only when relevant to the direction established by `caret-focus`; they cannot redirect the continuation.
- Preserve the existing seed/branch behavior and output contract.

## Data flow

1. Update and disclose the existing per-tab DOM text tree.
2. Read live caret text and build `CompletionDocumentContext`.
3. Serialize the shared attention window.
4. Generate retrieval terms from that window.
5. Complete knowledge matching and load matched Skill files.
6. Generate the seed recommendation from the same window plus matched knowledge.
7. Generate two branch alternatives using the same constraints.

Recommendation generation continues to wait for knowledge preparation to finish.

## Failure and safety behavior

- Preserve the existing untrusted-content warning for all document and Skill text.
- Empty attention layers are represented explicitly rather than replaced with invented content.
- Prompt projection failure fails the current preparation request; it does not silently revert to an unweighted full-document dump.
- Existing cancellation, revision, and caret-fingerprint checks remain unchanged.

## Verification

Add prompt-builder tests proving that:

- Both prompts contain the four ordered attention layers and identify the caret layer as highest priority.
- Retrieval wording scopes “central” and “representative” to the caret continuation topic.
- Recommendation wording contains no central/representative/summarization instruction.
- Recommendation instructions prevent background and Knowledge Skills from overriding a topic transition at the caret.
- Existing strict JSON retrieval and text-only recommendation contracts remain intact.
- Existing prompt, shared-package, web, and extension tests continue to pass.
