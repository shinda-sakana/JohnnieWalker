import type { DistillDatabase, StoredCard } from "@browser-distill/db"
import { buildDistillPrompt, buildReviewPrompt, distillResultSchema, pageInputSchema, reviewResultSchema, type PageInput, type ReviewResult } from "@browser-distill/shared"

export interface ModelGateway {
  distill(prompt: string): Promise<{ cards: Array<{ title:string; summary:string; keyPoints:string[]; tags:string[]; sourceContext?:string }> }>
  review(prompt: string): Promise<ReviewResult>
}

export function createServices(db: DistillDatabase, model: ModelGateway) {
  let reviewRunning = false
  return {
    async distillPage(input: PageInput): Promise<StoredCard[]> {
      const page=pageInputSchema.parse(input), job=db.createJob(page)
      try {
        const result=distillResultSchema.parse(await model.distill(buildDistillPrompt(page,db.activeSkills())))
        return db.completeJob(job.id,result.cards)
      } catch (error) { db.failJob(job.id,error instanceof Error?error.message:"Unknown model error"); throw error }
    },
    async runReview(trigger: "manual"|"scheduled") {
      if(reviewRunning) return {status:"skipped" as const,reason:"Review already running"}
      reviewRunning=true
      try {
        const after=db.lastSuccessfulFeedbackId(), feedback=db.getFeedbackSince(after), through=feedback.at(-1)?.id ?? after
        const reviewId=db.createReview(trigger,after,through)
        if(!feedback.length){db.finishReview(reviewId,"skipped");return {status:"skipped" as const,reason:"No new feedback"}}
        try {
          const current=db.activeSkills()[0]?.content ?? ""
          const result=reviewResultSchema.parse(await model.review(buildReviewPrompt(feedback.map(f=>({cardTitle:f.cardTitle,signal:f.signal})),current)))
          const existing=db.listSkills()[0]
          if(existing) db.addSkillVersion(existing.id,result.content,result.rationale)
          else db.createSkill(result.skillName,result.content,true,result.rationale)
          db.finishReview(reviewId,"succeeded")
          return {status:"succeeded" as const}
        } catch(error){db.finishReview(reviewId,"failed",error instanceof Error?error.message:"Unknown review error");throw error}
      } finally { reviewRunning=false }
    }
  }
}

export type Services = ReturnType<typeof createServices>
