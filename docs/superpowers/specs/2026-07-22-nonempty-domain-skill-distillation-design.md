# Non-empty domain Skill distillation design

## Goal

Every successful webpage distillation must create a new domain knowledge Skill or update an existing Skill with added or corrected knowledge. A successful distillation may never contain no Skill changes.

## Domain boundary

Knowledge Skills remain isolated by registrable root domain. Subdomains such as `gitcode.csdn.net` and `www.csdn.net` share the normalized `csdn.net` Skill collection. Skills from a different normalized root domain are never supplied to webpage distillation and cannot be referenced by its operations.

## Result contract

Webpage distillation accepts only these operations:

- `create`: the source represents a durable topic not adequately covered by a current-domain Skill.
- `update`: the source adds supported knowledge to, or corrects supported knowledge in, a current-domain Skill.

`unchanged` is removed from the model-facing distillation contract. The final result must contain at least one `create` or `update` operation. Empty operation arrays and legacy `unchanged` operations are invalid model output and must not be committed as successful runs.

This restriction applies both to the initial candidate and to the optional editorial review result. The editorial pass may reorganize or improve operations, but may not erase all changes.

## Runtime behavior

The prompt explicitly explains the create-versus-update decision and states that unrelated existing Skills require a new Skill rather than `unchanged`.

Model JSON validation rejects empty and legacy no-change results. The existing structured-output retry receives the validation error and asks the model for a corrected result. If the retry also fails, the job and read session fail with a clear error instead of reporting `succeeded` with an empty `domainSkillChanges` array.

The service retains its current normalized-domain lookup and also verifies that an update targets a Skill from the current normalized domain before committing it. No automatic low-quality Skill is synthesized by server code.

## Existing data

Previously successful runs with empty changes remain historical records. The two affected pages must be rerun after deployment to produce Skills under the stricter contract.

## Tests

Regression coverage must prove:

- prompts supply only the normalized current-domain Skills;
- prompts require `create` for a durable source unrelated to current-domain Skills;
- the model-facing schema rejects `unchanged` and empty operations;
- the editorial review cannot replace a valid mutation with an empty/no-change result;
- service operations cannot update a Skill belonging to another normalized domain;
- valid create and update flows still commit and enqueue their Skill changes.
