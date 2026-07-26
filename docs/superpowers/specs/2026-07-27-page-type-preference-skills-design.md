# Page-type Preference Skills Design

## Goal

Replace card like/dislike learning with request-time preference learning. When a webpage distillation includes a non-empty trusted user distillation requirement, the service reviews that requirement against existing preference Skills and may create, update, or leave them unchanged. Preferences are organized primarily by detected page type and retain normalized root domains as provenance and applicability context.

Knowledge-card favorites remain available. Likes, dislikes, feedback-driven review, and scheduled review are removed from the UI, API, runtime, and database.

## Chosen approach

Knowledge distillation and preference learning use two independent model steps in the same distillation request.

The existing domain knowledge Skill step remains authoritative and commits first. If the request has a non-empty `distillRequirement`, a second preference-review step receives the trusted requirement, detected page classification, normalized root domain, and current preference Skills. It returns a validated `create`, `update`, or `unchanged` decision.

This separation keeps preference validation and persistence failures from invalidating durable knowledge already distilled from the page. It also permits the preference prompt and result contract to evolve independently from domain knowledge Skill generation.

## Classification and identity

The existing document-reader classification is reused without adding another classifier. A preference observation contains:

- `kind`, such as `technical-docs`, `repository`, or `news`;
- `family`, such as `article`, `developer`, or `community`;
- normalized registrable root domain, using the same normalization as domain knowledge Skills;
- the exact non-empty trusted user distillation requirement.

Preference Skills are grouped primarily by the stable `kind + family` pair. The model may update an existing Skill that covers the pair or create a new focused Skill when the requirement represents a distinct reusable preference. The root domain is recorded in Skill content and version rationale as provenance and applicability context; it is not the primary identity key. This permits preferences to transfer across sites of the same type while preserving where they were learned.

Legacy direct `/api/distill` requests do not currently carry document-reader classification. They derive a conservative `generic/generic` classification unless the caller supplies a validated classification in the shared page input. Progressive snapshot sessions always pass their detected classification explicitly.

## Request flow

1. Validate the page input and normalize its root domain.
2. Run and commit the existing domain knowledge Skill distillation.
3. Complete the primary knowledge job exactly as today.
4. If `distillRequirement` is absent or blank, return without invoking preference review.
5. Otherwise, invoke the preference-review model with:
   - the trusted requirement;
   - `kind`, `family`, and classification confidence;
   - normalized root domain;
   - all current preference Skills and active versions.
6. Validate one preference operation:
   - `create` includes a name and complete content;
   - `update` identifies an existing preference Skill and includes complete replacement content;
   - `unchanged` includes a concrete rationale.
7. Persist a new preference Skill or immutable version when required. Content-identical updates are treated as unchanged.
8. Return the knowledge result plus a compact preference-review outcome for session observability.

Preference review is a post-commit best-effort step. Any model, validation, or database error is caught and represented as a preference-review failure. It does not roll back knowledge Skill changes, fail the job, or mark a progressive distillation session as failed.

## Preference Skill content

Preference Skills describe reusable extraction behavior, not facts from the source page. Each Skill states:

- the target `kind + family` scope;
- preferred topics, evidence, detail level, structure, or exclusions inferred only from trusted user requirements;
- root domains observed for the preference;
- conflicts or refinements introduced by later requirements.

The model must not infer preferences from page text, generated cards, knowledge Skill content, or the absence of a requirement. Existing preference content is preserved unless the new trusted requirement explicitly refines or conflicts with it. A one-off request that provides no reusable guidance may return `unchanged`.

## Data model and migration

The `skills` and `skill_versions` tables remain the preference Skill store so existing preferences and version history continue to work.

The migration removes obsolete feedback storage:

- rebuild `cards` without the `preference` column while preserving all card content, current versions, archive state, and `favorite` values;
- drop `feedback_events`;
- drop `reviews`;
- remove `auto_review_enabled` and `review_interval_minutes` from `settings`, rebuilding the table around the still-used card similarity threshold and top-K values;
- remove feedback cursor and review repository methods and types.

Historical like/dislike events and review records are deleted rather than converted. Existing preference Skills are retained and become context for request-time preference review.

## API and UI changes

The shared knowledge-card contract removes `preference`. The feedback patch contract accepts only `favorite`, and the existing feedback route remains as the favorite mutation endpoint.

The management card page removes liked/disliked filters and like/dislike controls. The extension result cards remove like/dislike controls. Favorite controls and filtering remain unchanged.

Like/dislike semantic icon names and imports are removed where they no longer have consumers. Preference management screens continue to manage enabled preference Skills and their versions.

The settings screen and settings API remove automatic review enablement and review interval. Manual review controls and endpoints are removed. The runtime scheduler no longer checks or invokes preference review.

## Observability and errors

Progressive session results include an optional preference-review summary with status `created`, `updated`, `unchanged`, `skipped`, or `failed`, the target Skill/version when applicable, and a rationale or sanitized error message. The trusted requirement and detected classification already visible in session detail remain the evidence for the decision.

Direct distillation responses may include the same compact outcome. Existing clients that only consume domain and knowledge Skill changes remain compatible by ignoring the additional field.

Errors from preference review are logged with enough context to identify the session and page classification but must not log full preference Skill bodies unnecessarily.

## Testing

Automated regression coverage proves:

- existing databases migrate without losing cards, favorites, versions, sources, preference Skills, or similarity settings;
- the migrated schema contains no card preference field, feedback events, review table, or review settings;
- favorite mutation remains valid and preference mutation is rejected;
- card responses and shared contracts contain no like/dislike preference state;
- management and extension card UIs contain no liked/disliked filters or controls;
- a blank requirement skips preference review entirely;
- a non-empty requirement passes classification, normalized root domain, and existing preference Skills to the review model;
- valid create, update, identical-update, and unchanged decisions persist correctly;
- page text alone never triggers preference learning;
- a preference model, validation, or persistence failure leaves committed knowledge Skills and the overall distillation successful;
- progressive sessions expose the preference-review outcome;
- scheduled and manual feedback-review paths no longer exist;
- repository tests, application tests, type checks, and production builds pass.

## Acceptance criteria

1. No user-facing like or dislike feature remains in the management application or extension.
2. No database column or table remains solely for likes, dislikes, feedback events, or scheduled feedback review.
3. Favorites behave exactly as before.
4. Distilling without a user requirement never invokes or changes preference Skills.
5. Distilling with a user requirement reviews preferences by `kind + family`, records normalized domains as context, and can create, update, or leave preference Skills unchanged.
6. Preference-review failure never fails or rolls back successful domain knowledge distillation.
7. Existing preference Skills survive migration and participate in the new review logic.
