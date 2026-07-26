import type { DistillDatabase, DomainSkillMutationOperation } from "@browser-distill/db"
import {
  buildDistillPrompt,
  buildReviewPrompt,
  domainDistillResultSchema,
  pageInputSchema,
  reviewResultSchema,
  type DomainDistillResult,
  type CardReconciliationResult,
  type CompletionCandidateBatch,
  type PageInput,
  type ReviewResult,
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
  distill(prompt: string): Promise<DomainDistillResult>
  review(prompt: string): Promise<ReviewResult>
  reconcile?(prompt: string): Promise<CardReconciliationResult>
  complete?(
    prompt: string,
    toolbox: CompletionSkillToolbox,
  ): Promise<CompletionCandidateBatch>
}
export type DomainSkillChange = {
  skillId: string
  slug: string
  name: string
  versionId: string
  changeSummary: string
  diff: ReturnType<typeof createLineDiff>
}

export function createServices(
  db: DistillDatabase,
  model: ModelGateway,
  options: {
    skillRoot?: string
    materialize?: typeof materializeSkill
    onSkillCommitted?: () => void
  } = {},
) {
  let reviewRunning = false
  const skillRoot = options.skillRoot ?? resolve(process.cwd(), "data/skills"),
    materialize = options.materialize ?? materializeSkill
  return {
    async distillPage(
      input: PageInput,
    ): Promise<{ domain: string; domainSkillChanges: DomainSkillChange[] }> {
      const page = pageInputSchema.parse(input),
        job = db.createJob(page)
      try {
        const domain = normalizeDomain(page.url),
          existing = db.listDomainSkills(domain)
        const result = domainDistillResultSchema.parse(
          await model.distill(
            buildDistillPrompt(
              page,
              db.activeSkills(),
              existing.map(skill => ({
                id: skill.id,
                slug: skill.slug,
                name: skill.name,
                summary: skill.summary,
                files: skill.currentVersion.files,
              })),
            ),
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
        return { domain, domainSkillChanges }
      } catch (error) {
        db.failJob(job.id, error instanceof Error ? error.message : "Unknown model error")
        throw error
      }
    },
    async runReview(trigger: "manual" | "scheduled") {
      if (reviewRunning) return { status: "skipped" as const, reason: "Review already running" }
      reviewRunning = true
      try {
        const after = db.lastSuccessfulFeedbackId(),
          feedback = db.getFeedbackSince(after),
          through = feedback.at(-1)?.id ?? after
        const reviewId = db.createReview(trigger, after, through)
        if (!feedback.length) {
          db.finishReview(reviewId, "skipped")
          return { status: "skipped" as const, reason: "No new feedback" }
        }
        try {
          const preferences = db.activeSkills()
          const learningFeedback = feedback.filter(
            item => item.signal === "like" || item.signal === "dislike",
          )
          if (!learningFeedback.length) {
            db.finishReview(reviewId, "skipped")
            return { status: "skipped" as const, reason: "No new preference feedback" }
          }
          const result = reviewResultSchema.parse(
            await model.review(
              buildReviewPrompt(
                learningFeedback.map(f => ({ cardTitle: f.cardTitle, signal: f.signal })),
                preferences.map(skill => ({ name: skill.name, content: skill.content })),
              ),
            ),
          )
          const existing = db.listSkills().find(skill => skill.name === result.skillName)
          if (existing) db.addSkillVersion(existing.id, result.content, result.rationale)
          else db.createSkill(result.skillName, result.content, true, result.rationale)
          db.finishReview(reviewId, "succeeded")
          return { status: "succeeded" as const }
        } catch (error) {
          db.finishReview(
            reviewId,
            "failed",
            error instanceof Error ? error.message : "Unknown review error",
          )
          throw error
        }
      } finally {
        reviewRunning = false
      }
    },
  }
}

export type Services = ReturnType<typeof createServices>
