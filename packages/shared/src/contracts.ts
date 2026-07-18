import { z } from "zod"

export const pageInputSchema = z.object({
  title: z.string().trim().min(1).max(500),
  url: z.string().url(),
  content: z.string().trim().min(20).max(120_000),
  description: z.string().max(2_000).optional()
})

export const knowledgeCardSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1).max(240),
  summary: z.string().trim().min(1).max(2_000),
  keyPoints: z.array(z.string().trim().min(1).max(500)).min(1).max(8),
  tags: z.array(z.string().trim().min(1).max(50)).max(8).default([]),
  sourceContext: z.string().max(1_000).optional(),
  favorite: z.boolean().default(false),
  preference: z.enum(["like", "dislike"]).nullable().default(null),
  createdAt: z.string().optional()
})

export const distillResultSchema = z.object({ cards: z.array(knowledgeCardSchema.omit({ id: true, favorite: true, preference: true, createdAt: true })).min(1).max(12) })
export const feedbackPatchSchema = z.object({ favorite: z.boolean().optional(), preference: z.enum(["like", "dislike"]).nullable().optional() }).refine(v => v.favorite !== undefined || v.preference !== undefined, "At least one feedback field is required")
export const settingsSchema = z.object({ autoReviewEnabled: z.boolean(), reviewIntervalMinutes: z.number().int().min(1).max(10_080) })
export const skillInputSchema = z.object({ name: z.string().trim().min(1).max(100), content: z.string().trim().min(1).max(12_000), enabled: z.boolean().default(true) })
export const reviewResultSchema = z.object({ skillName: z.string().trim().min(1).max(100), content: z.string().trim().min(1).max(12_000), rationale: z.string().trim().min(1).max(2_000) })

export type PageInput = z.infer<typeof pageInputSchema>
export type KnowledgeCard = z.infer<typeof knowledgeCardSchema>
export type FeedbackPatch = z.infer<typeof feedbackPatchSchema>
export type Settings = z.infer<typeof settingsSchema>
export type ReviewResult = z.infer<typeof reviewResultSchema>

export type SkillPrompt = { name: string; content: string }
export type ReviewFeedback = { cardTitle: string; signal: "like" | "dislike" | "favorite" | "unfavorite" }
