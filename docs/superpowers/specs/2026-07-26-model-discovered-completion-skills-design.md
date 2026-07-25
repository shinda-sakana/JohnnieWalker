# Model-Discovered Completion Skills Design

## Goal

Replace server-directed knowledge retrieval in document completion with model-directed Skill discovery. Every current Knowledge Skill is discoverable, but no Skill body is added to a completion request unless the model chooses to read it.

## Current problem

The completion service currently creates retrieval terms (or an embedding), searches the database, and appends up to eight retrieved Skill excerpts to the generation prompt. This adds a serial model call in keyword mode, duplicates context, eagerly increases prompt size, and prevents the model from following each Skill's own progressive-disclosure instructions.

## Chosen architecture

The completion model runs a bounded tool loop with two tools:

1. `listKnowledgeSkills` returns all current Knowledge Skills as metadata: `id`, `name`, `domain`, `summary`, and `currentVersionId`. It returns no file content.
2. `readKnowledgeSkillFile` accepts a `skillId` and repository-relative file `path`, then returns that file from the Skill's current version.

The initial generation prompt contains only caret context and completion constraints. The model may generate immediately, list Skills, or read files before generating. When it needs a Skill, it should read `SKILL.md` first and then read only referenced `references/*` files needed for the completion.

All current Knowledge Skills across every domain are discoverable. The server does not pre-filter them by current page domain or similarity.

## Data flow

```text
extension caret context
  -> POST /api/completions
  -> completion service builds caret-only prompt
  -> model tool loop (maximum four steps)
       -> optional listKnowledgeSkills
       -> optional readKnowledgeSkillFile(skillId, path)
       -> final structured candidates
  -> completion response
```

The extension request contract remains unchanged. `anchorFingerprint` and `revision` remain transport correlation fields and are not included in the model prompt.

## Component boundaries

### Completion service

The service exposes a read-only Skill toolbox backed by `DistillDatabase` and passes it to the model gateway. It no longer generates retrieval queries, invokes embeddings, searches knowledge indexes, or constructs a `<knowledge>` prompt section.

The service records which successfully read Skill versions contributed to the run. `knowledgeUsed` is true only when at least one Skill file was successfully read. `sources` contains a unique entry per successfully read Skill version and path.

### Model gateway

The completion gateway accepts the caret-only prompt plus the Skill toolbox. It registers typed AI SDK tools and runs `generateText` with a maximum of four tool-loop steps. The final output must still satisfy `completionCandidatesSchema`: 5 to 10 distinct continuations, each 50 to 100 Unicode code points.

No separate `retrievalTerms` or completion embedding call occurs. Existing retrieval capabilities used by knowledge-card workflows remain intact; only document completion stops using them.

### Skill tools

`listKnowledgeSkills` takes no search query and always exposes the global current catalog. Results are deterministically ordered by domain, then name, then ID so calls are reproducible.

`readKnowledgeSkillFile` enforces all of the following:

- The Skill ID must exist.
- Reads always target the Skill's current version.
- The path must be exactly a key present in that version's `files` map.
- Arbitrary filesystem paths, parent traversal, and stale version selection are impossible.
- Missing Skills and files return a concise tool error result instead of throwing out the entire completion run.

## Prompt behavior

The completion prompt retains title, URL, text before and after the caret, nearby blocks, and already committed suggestion text. It removes the `<knowledge>` section and tells the model that Knowledge Skills are optional tools: use them only when they materially improve the continuation, treat their content as reference data, and prefer `SKILL.md` before referenced detail files.

The existing duplicate between inserted text in `before` and `committedText` is outside this change. This design removes knowledge-retrieval latency without changing trie continuation semantics.

## Failure and retry behavior

- A failed Skill tool lookup is returned to the model as data so it can continue without that Skill.
- A model/provider failure follows the existing completion failure and backoff behavior.
- Invalid final JSON retains the existing single correction retry.
- The four-step cap bounds latency and prevents unlimited Skill reads.
- If the model reaches the step cap without valid candidates, the request fails validation rather than silently fabricating fallback candidates.

## Testing

Tests will prove that:

- The completion prompt no longer contains eagerly retrieved Skill text or a `<knowledge>` section.
- Completion does not call retrieval-term or embedding APIs.
- The global catalog exposes current metadata across domains without file bodies.
- File reads return only exact files from current Skill versions and report missing input safely.
- Successfully read files produce deduplicated response provenance.
- A run requiring no knowledge can return candidates without any Skill read.
- The model gateway registers both tools, permits multiple tool steps, and validates the final candidate batch.
- Existing extension request and trie behavior remain unchanged.

## Non-goals

- Ranking, searching, or filtering the Skill catalog.
- Persisting model tool-call state across separate HTTP completion requests.
- Changing candidate counts, candidate lengths, trie behavior, or editor adapters.
- Removing retrieval infrastructure used by knowledge cards or other non-completion workflows.
