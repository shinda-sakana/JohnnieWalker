import type { DistillDatabase, StoredCard } from "@browser-distill/db"
import {
  buildDistillPrompt,
  buildReviewPrompt,
  domainDistillResultSchema,
  pageInputSchema,
  reviewResultSchema,
  type DomainDistillResult,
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

export interface ModelGateway {
  distill(prompt: string): Promise<DomainDistillResult>
  review(prompt: string): Promise<ReviewResult>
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
  options: { skillRoot?: string; materialize?: typeof materializeSkill } = {},
) {
  let reviewRunning = false
  const skillRoot = options.skillRoot ?? resolve(process.cwd(), "data/skills"),
    materialize = options.materialize ?? materializeSkill
  return {
    async distillPage(
      input: PageInput,
    ): Promise<{ cards: StoredCard[]; domain: string; domainSkillChanges: DomainSkillChange[] }> {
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
        const cards = db.completeJob(job.id, result.cards),
          domainSkillChanges: DomainSkillChange[] = []
        for (const operation of result.skillOperations) {
          if (operation.operation === "unchanged") continue
          const current =
            operation.operation === "update" ? db.getDomainSkillById(operation.skillId!) : undefined
          if (operation.operation === "update" && (!current || current.domain !== domain))
            throw new Error("Domain skill update target is invalid")
          const files = validateSkillFiles(operation.files!),
            before = current ? expandReferences(current.currentVersion.files) : "",
            name = operation.name ?? current?.name,
            summary = operation.summary ?? current?.summary
          if (!name || !summary) throw new Error("Domain skill metadata is incomplete")
          const applied = db.applyDomainSkillVersion({
            domain,
            slug: current?.slug ?? operation.slug!,
            name,
            summary,
            files,
            sourceUrl: page.url,
            changeSummary: operation.changeSummary,
          })
          if (applied.changed) {
            await materialize(skillRoot, domain, applied.skill.slug, files)
            const after = expandReferences(files)
            domainSkillChanges.push({
              skillId: applied.skill.id,
              slug: applied.skill.slug,
              name: applied.skill.name,
              versionId: applied.version!.id,
              changeSummary: operation.changeSummary,
              diff: createLineDiff(before, after),
            })
          }
        }
        db.recordDomainDistillRun(domain, page.url, result.skillOperations, "succeeded")
        return { cards, domain, domainSkillChanges }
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
          const current = db.activeSkills()[0]?.content ?? ""
          const result = reviewResultSchema.parse(
            await model.review(
              buildReviewPrompt(
                feedback.map(f => ({ cardTitle: f.cardTitle, signal: f.signal })),
                current,
              ),
            ),
          )
          const existing = db.listSkills()[0]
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
