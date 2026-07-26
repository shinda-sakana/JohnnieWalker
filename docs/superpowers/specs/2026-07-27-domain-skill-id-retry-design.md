# Domain Skill ID Retry Design

## Goal

Prevent a page distillation from reaching the database with an `update.skillId` that was not offered as an existing Knowledge Skill for the current normalized domain. Invalid model references should receive precise corrective feedback and one regeneration opportunity.

## Validation boundary

The service already knows the complete set of current-domain Knowledge Skill IDs before building the distillation prompt. It passes this allowlist alongside the prompt to the model gateway. Validation occurs while parsing each structured model response, before any mutation is prepared or written.

For every `update` operation, `skillId` must exactly equal an ID in the allowlist. `create` operations remain unaffected. A non-empty but unknown ID, a slug used as an ID, an ID from another domain, and a fabricated UUID are all validation failures.

## Retry and fallback behavior

The existing JSON generation helper permits two total attempts per generation stage. Allowlist failure participates in that mechanism:

1. Reject the invalid structured response with an error that identifies the invalid target and lists the exact allowed IDs.
2. Append that error to the retry prompt and request one corrected complete JSON response.
3. If the initial candidate remains invalid after its retry, fail the distillation without touching domain Skills.
4. If the editorial review remains invalid after its retry but the initial candidate was valid, preserve the existing safe behavior and fall back to the validated candidate.

The server never guesses an intended target, maps a slug automatically, or converts an invalid `update` into `create`, because those behaviors can silently mutate the wrong Skill or create duplicates.

## Interfaces

Extend `ModelGateway.distill` to accept an optional constraint object containing `allowedSkillIds`. `createServices` supplies the IDs from the exact `existing` Skill list used to construct the prompt. The DeepSeek gateway creates a request-scoped parser that combines the existing domain output schema with allowlist membership validation.

Keeping the allowlist separate from prompt parsing avoids extracting identifiers back out of text and makes the trust boundary explicit and testable.

## Diagnostics

Allowlist errors include the generation stage, invalid target ID, normalized current domain at the service boundary, and allowed target IDs. They must not include source page content or Skill file bodies. Existing generic session error handling may surface the final validation message when both initial attempts fail.

## Testing

- Model gateway tests prove an invalid initial ID receives corrective feedback and a valid retry is returned.
- Model gateway tests prove an invalid editorial ID retries and then falls back to the valid initial candidate.
- Service tests prove the exact current-domain ID allowlist reaches the gateway.
- Existing database domain isolation remains unchanged as defense in depth.
- Full tests, type checking, and production builds run before completion.
