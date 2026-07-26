# Manual Preference Skill Selection Design

## Goal

Let users explicitly choose which preference Skills guide a page distillation from the browser extension. No preference Skill is selected automatically, and an empty selection is valid.

## Confirmed behavior

- The extension distillation panel displays a multi-select field named `偏好选项`.
- Each fresh popup/panel load starts with no selected preference Skills. The selection is not persisted globally, per site, or per page type.
- The selector lists currently enabled preference Skills. It never preselects entries based on the site, page content, prior selections, or other heuristics.
- The extension sends `selectedPreferenceSkillIds` with both progressive snapshot uploads and direct distillation fallback requests.
- A missing or empty `selectedPreferenceSkillIds` value means that the page-distillation model receives no preference Skills. The server must not fall back to every enabled Skill.
- The server resolves IDs against current database state and silently excludes missing or disabled Skills.

## Two distinct model contexts

### Page-distillation model

The page-distillation model receives only the enabled preference Skills explicitly selected for the current request. The selected Skills are optional guidance rather than mandatory output instructions. With an empty selection, the model sees no preference Skill context.

### Preference-review model

Preference review remains conditional on a non-empty user distillation requirement. When triggered, this model receives:

- the user's distillation requirement as the primary decision signal;
- all currently enabled preference Skills so it can decide whether to update an existing Skill, add a new Skill, or make no change;
- the IDs selected for the current page distillation, marked as contextual references rather than a restriction on which Skill may be updated.

Thus manual selection limits preference discovery during page distillation, but does not hide existing Skills from the later review that maintains the preference library.

## Request and session contract

Add `selectedPreferenceSkillIds: string[]` to the shared page/distillation input contract. Default it to an empty array at request boundaries for backward compatibility while preserving the rule that omission never enables automatic selection.

For progressive capture, store the array in snapshot metadata and carry it through session materialization into the final page input. For direct fallback, include it directly in the distillation request.

The database exposes a lookup that returns enabled active Skill content for an explicit set of IDs while preserving a deterministic order. Existing all-active lookup remains available only for preference review and other explicitly all-Skill workflows.

## Extension interaction

The popup loads the available Skill summaries when it opens. A load failure leaves the selection empty and presents a non-blocking error/retry state; it must not block distillation without preferences. Users can select or clear multiple Skills before starting distillation.

The selector needs names and IDs only. Skill version contents remain server-side and are resolved at request time, preventing stale prompt content and keeping request payloads small.

## Error handling and compatibility

- Unknown, deleted, duplicated, or disabled IDs do not fail the distillation request; they are filtered out.
- Failure to load the selectable list does not prevent an unassisted distillation.
- Older clients that omit the field behave exactly like an empty selection.
- Existing API consumers do not gain implicit access to all preference Skills.

## Testing

Tests cover:

- schema defaulting and validation for selected IDs;
- explicit database filtering, disabled/missing IDs, deduplication, and deterministic ordering;
- prompt construction with selected, empty, and omitted selections;
- preference review seeing all enabled Skills while receiving selected IDs as reference markers;
- snapshot metadata propagation and direct-request propagation;
- popup initial empty state, manual selection/clearing, and non-blocking list-load failure.

Run focused tests first, then the full repository test suite, type checking, and production builds before completion.
