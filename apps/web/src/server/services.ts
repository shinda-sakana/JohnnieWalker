import type { DistillDatabase, DomainSkillMutationOperation } from "@browser-distill/db"
import {
  buildDistillPrompt,
  buildPreferenceReviewPrompt,
  domainDistillResultSchema,
  pageInputSchema,
  preferenceReviewResultSchema,
  type DomainDistillResult,
  type CardReconciliationResult,
  type CompletionCandidateBatch,
  type PageInput,
  type PreferenceReviewResult,
} from "@browser-distill/shared"
import { resolve } from "node:path"
import {
  createLineDiff,
  expandReferences,
  materializeSkill,
  normalizeDomain,
  validateSkillFiles,
} from "./skill-documents"
import type { CompletionSkillToolbox } from "./completion-service"

export interface ModelGateway {
  embeddingModel?: string
  embedMany?(values: string[]): Promise<number[][]>
  retrievalTerms?(text: string): Promise<string[]>
  completionTerms?(prompt: string, signal?: AbortSignal): Promise<string[]>
  distill(
    prompt: string,
    constraints?: { allowedSkillIds: string[]; domain?: string },
  ): Promise<DomainDistillResult>
  reviewPreference(prompt: string): Promise<PreferenceReviewResult>
  reconcile?(prompt: string): Promise<CardReconciliationResult>
  complete?(prompt: string, toolbox: CompletionSkillToolbox): Promise<CompletionCandidateBatch>
}
export type DomainSkillChange = {
  skillId: string
  slug: string
  name: string
  versionId: string
  changeSummary: string
  diff: ReturnType<typeof createLineDiff>
}
export type PreferenceReviewOutcome =
  | { status: "skipped"; rationale: string }
  | { status: "created" | "updated"; skillId: string; versionId: string; rationale: string }
  | { status: "unchanged"; skillId?: string; versionId?: string; rationale: string }
  | { status: "failed"; error: string }

export function createServices(
  db: DistillDatabase,
  model: ModelGateway,
  options: {
    skillRoot?: string
    materialize?: typeof materializeSkill
    onSkillCommitted?: () => void
  } = {},
) {
  const skillRoot = options.skillRoot ?? resolve(process.cwd(), "data/skills"),
    materialize = options.materialize ?? materializeSkill
  return {
    async distillPage(input: PageInput): Promise<{
      domain: string
      domainSkillChanges: DomainSkillChange[]
      preferenceReview: PreferenceReviewOutcome
    }> {
      const page = pageInputSchema.parse(input),
        job = db.createJob(page)
      try {
        const domain = normalizeDomain(page.url),
          existing = db.listDomainSkills(domain),
          selectedPreferences = db.activeSkillsByIds(page.selectedPreferenceSkillIds)
        const result = domainDistillResultSchema.parse(
          await model.distill(
            buildDistillPrompt(
              page,
              selectedPreferences,
              existing.map(skill => ({
                id: skill.id,
                slug: skill.slug,
                name: skill.name,
                summary: skill.summary,
                files: skill.currentVersion.files,
              })),
            ),
            { allowedSkillIds: existing.map(skill => skill.id), domain },
          ),
        )
        const operations: DomainSkillMutationOperation[] = result.skillOperations.map(operation => {
          if (operation.operation === "create")
            return {
              operation: "create",
              slug: operation.slug!,
              name: operation.name!,
              summary: operation.summary!,
              files: validateSkillFiles(operation.files!),
              changeSummary: operation.changeSummary,
            }
          return {
            operation: "update",
            skillId: operation.skillId!,
            slug: operation.slug,
            name: operation.name,
            summary: operation.summary,
            files: validateSkillFiles(operation.files!),
            changeSummary: operation.changeSummary,
          }
        })
        const preparedDiffs = operations.map(operation => {
          if (operation.operation === "unchanged" || operation.operation === "delete")
            return undefined
          const current =
              operation.operation === "update"
                ? db.getDomainSkillById(operation.skillId)
                : undefined,
            before = current ? expandReferences(current.currentVersion.files) : "",
            after = expandReferences(operation.files)
          return createLineDiff(before, after)
        })
        const appliedOperations = db.applyDomainSkillOperations(operations, {
            domain,
            sourceUrl: page.url,
          }),
          domainSkillChanges: DomainSkillChange[] = []
        db.completeJob(job.id, [])
        if (appliedOperations.some(operation => operation.changed)) options.onSkillCommitted?.()
        for (const [index, applied] of appliedOperations.entries()) {
          if (applied.changed) {
            domainSkillChanges.push({
              skillId: applied.skill!.id,
              slug: applied.skill!.slug,
              name: applied.skill!.name,
              versionId: applied.version!.id,
              changeSummary: applied.version!.changeSummary,
              diff: preparedDiffs[index]!,
            })
            try {
              await materialize(skillRoot, domain, applied.skill!.slug, applied.version!.files)
            } catch (error) {
              console.error("Failed to materialize committed domain skill", error)
            }
          }
        }
        try {
          db.recordDomainDistillRun(domain, page.url, result.skillOperations, "succeeded")
        } catch (error) {
          console.error("Failed to record committed domain skill distillation", error)
        }
        let preferenceReview: PreferenceReviewOutcome = {
          status: "skipped",
          rationale: "No trusted user distillation requirement",
        }
        const requirement = page.distillRequirement?.trim()
        if (requirement) {
          try {
            const classification = page.classification ?? {
              kind: "generic",
              family: "generic",
              confidence: 0.5,
            }
            const decision = preferenceReviewResultSchema.parse(
              await model.reviewPreference(
                buildPreferenceReviewPrompt({
                  requirement,
                  classification,
                  domain,
                  skills: db.activeSkills(),
                  selectedSkillIds: selectedPreferences.map(skill => skill.id),
                }),
              ),
            )
            if (decision.operation === "create") {
              const skill = db.createSkill(
                decision.name,
                decision.content,
                true,
                decision.rationale,
              )
              preferenceReview = {
                status: "created",
                skillId: skill.id,
                versionId: skill.activeVersionId,
                rationale: decision.rationale,
              }
            } else if (decision.operation === "update") {
              const skill = db.listSkills().find(item => item.id === decision.skillId)
              if (!skill) throw new Error("Preference Skill update target is invalid")
              const update = db.addSkillVersion(skill.id, decision.content, decision.rationale)
              preferenceReview = update.changed
                ? {
                    status: "updated",
                    skillId: skill.id,
                    versionId: update.versionId,
                    rationale: decision.rationale,
                  }
                : {
                    status: "unchanged",
                    skillId: skill.id,
                    versionId: update.versionId,
                    rationale: decision.rationale,
                  }
            } else preferenceReview = { status: "unchanged", rationale: decision.rationale }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "Unknown preference review error"
            console.error("Failed to review page-type preference", error)
            preferenceReview = { status: "failed", error: message }
          }
        }
        return { domain, domainSkillChanges, preferenceReview }
      } catch (error) {
        db.failJob(job.id, error instanceof Error ? error.message : "Unknown model error")
        throw error
      }
    },
  }
}

export type Services = ReturnType<typeof createServices>
