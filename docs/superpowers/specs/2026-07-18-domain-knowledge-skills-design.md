# Domain Knowledge Skills Design

## Goal

Turn every successful webpage distillation into one or more durable, versioned Markdown knowledge skills for the page's registrable domain. Subsequent distillations on that domain use the existing skills as context and let the model create, update, or leave skills unchanged.

## Storage and Identity

Subdomains share their registrable domain, while IP addresses, localhost, and special hosts use the full host. Each domain can own multiple skills, identified by a stable slug. The current files live under `data/skills/<domain>/<slug>/SKILL.md` with progressively loaded material in `references/*.md`.

SQLite stores skill metadata, immutable full-file snapshots, parent versions, source pages, content hashes, change summaries, and distillation runs. A content-identical result records a run but does not create a version. Restoring an old version creates a new version.

## Distillation

The model receives the page, cross-domain personalization preferences, and summaries of every skill for the current domain. It returns validated `create`, `update`, or `unchanged` operations. Updates contain a complete desired file set so the service can validate paths and references before atomically applying the version.

The resulting knowledge cards remain available for compact feedback. The knowledge skill is the durable domain artifact and becomes context for later distillations.

## Markdown References and Preview

A fenced block with language `distill:ref` contains one relative reference path, such as `references/consensus.md`. Preview expansion resolves these blocks recursively within the skill root, rejects absolute paths and parent traversal, detects cycles, and limits recursion depth.

The management application offers domain/skill navigation, rendered full-document preview, source Markdown, version history, arbitrary two-version line diff, source provenance, restore, and change summaries. Rendering uses `react-markdown` with GFM and polished typography for headings, tables, blockquotes, links, and code.

## Chrome Side Panel

The extension uses Chrome's native Side Panel API. Starting distillation opens the panel. The panel follows active-tab changes, selects the matching domain, lists all skills for that domain, and preserves the user's preview/diff mode. After distillation it refreshes automatically and defaults to a red/green latest-version diff.

## Safety and Verification

The model never writes files directly. Schema validation, safe relative paths, reference validation, content hashing, database transactions, and atomic file replacement guard every mutation. Tests cover domain normalization, multiple-skill decisions, create/update/no-change, snapshots, restore, reference expansion and traversal/cycle rejection, line diffs, and extension tab/update behavior. Full tests, type checks, builds, a local API health check, and an opt-in real DeepSeek smoke verify completion.
