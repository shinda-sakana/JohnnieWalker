import { z } from "zod"

export const pageInputSchema = z.object({
  title: z.string().trim().min(1).max(500),
  url: z.string().url(),
  content: z.string().trim().min(20).max(120_000),
  description: z.string().max(2_000).optional(),
  distillRequirement: z.string().trim().min(1).max(2_000).optional(),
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
  createdAt: z.string().optional(),
})

export const knowledgeCardVersionSchema = knowledgeCardSchema
  .omit({ id: true, favorite: true, preference: true, createdAt: true })
  .extend({
    id: z.string(),
    cardId: z.string(),
    parentVersionId: z.string().nullable(),
    changeReason: z.string(),
    createdAt: z.string(),
  })

export const cardSettingsSchema = z.object({
  similarityThreshold: z.number().min(0).max(1),
  topK: z.number().int().min(1),
})

const knowledgeCardDraftSchema = knowledgeCardSchema.omit({
  id: true,
  favorite: true,
  preference: true,
  createdAt: true,
})

export const distillResultSchema = z.object({
  cards: z.array(knowledgeCardDraftSchema).min(1).max(12),
})
export const feedbackPatchSchema = z
  .object({
    favorite: z.boolean().optional(),
    preference: z.enum(["like", "dislike"]).nullable().optional(),
  })
  .refine(
    v => v.favorite !== undefined || v.preference !== undefined,
    "At least one feedback field is required",
  )
export const settingsSchema = z.object({
  autoReviewEnabled: z.boolean(),
  reviewIntervalMinutes: z.number().int().min(1).max(10_080),
  similarityThreshold: z.number().gt(0).max(1),
  topK: z.number().int().min(1).max(50),
})
export const skillInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  content: z.string().trim().min(1).max(12_000),
  enabled: z.boolean().default(true),
})
export const reviewResultSchema = z.object({
  skillName: z.string().trim().min(1).max(100),
  content: z.string().trim().min(1).max(12_000),
  rationale: z.string().trim().min(1).max(2_000),
})
export const domainSkillOperationSchema = z
  .object({
    operation: z.enum(["create", "update", "unchanged"]),
    skillId: z
      .string()
      .nullish()
      .transform(value => value ?? undefined),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80)
      .nullish()
      .transform(value => value ?? undefined),
    name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .nullish()
      .transform(value => value ?? undefined),
    summary: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .nullish()
      .transform(value => value ?? undefined),
    files: z
      .record(z.string().min(1))
      .nullish()
      .transform(value => value ?? undefined),
    changeSummary: z.string().trim().min(1).max(1_000),
  })
  .superRefine((value, ctx) => {
    if (value.operation === "create" && !value.slug)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "New skills require a slug",
        path: ["slug"],
      })
    if (value.operation === "create" && !value.name)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "New skills require a name",
        path: ["name"],
      })
    if (value.operation === "create" && !value.summary)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "New skills require a summary",
        path: ["summary"],
      })
    if (value.operation !== "unchanged" && !value.files?.["SKILL.md"])
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Changed skills require SKILL.md",
        path: ["files"],
      })
    if (value.operation === "update" && !value.skillId)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Updates require skillId",
        path: ["skillId"],
      })
  })
export const domainDistillResultSchema = z
  .object({
    skillOperations: z.array(domainSkillOperationSchema),
  })
  .strict()

const cardContentSchema = knowledgeCardSchema.omit({
  id: true,
  favorite: true,
  preference: true,
  createdAt: true,
})
const supportingSkillSchema = z.object({
  skillId: z.string().min(1),
  skillVersionId: z.string().min(1),
})
export const cardReconciliationDecisionSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("create"),
    card: cardContentSchema,
    changeReason: z.string().min(1),
    supportingSkills: z.array(supportingSkillSchema).min(1),
  }),
  z.object({
    operation: z.literal("revise"),
    cardId: z.string().min(1),
    card: cardContentSchema,
    changeReason: z.string().min(1),
    supportingSkills: z.array(supportingSkillSchema).min(1),
  }),
  z.object({
    operation: z.literal("archive"),
    cardId: z.string().min(1),
    reason: z.string().min(1),
  }),
  z.object({ operation: z.literal("unchanged"), reason: z.string().min(1) }),
])
export const cardReconciliationResultSchema = z
  .object({ decisions: z.array(cardReconciliationDecisionSchema).min(1).max(12) })
  .strict()

export type PageInput = z.infer<typeof pageInputSchema>
export type KnowledgeCard = z.infer<typeof knowledgeCardSchema>
export type KnowledgeCardVersion = z.infer<typeof knowledgeCardVersionSchema>
export type CardSettings = z.infer<typeof cardSettingsSchema>
export type FeedbackPatch = z.infer<typeof feedbackPatchSchema>
export type Settings = z.infer<typeof settingsSchema>
export type ReviewResult = z.infer<typeof reviewResultSchema>
export type DomainDistillResult = z.infer<typeof domainDistillResultSchema>
export type DomainSkillOperation = z.infer<typeof domainSkillOperationSchema>
export type CardReconciliationDecision = z.infer<typeof cardReconciliationDecisionSchema>
export type CardReconciliationResult = z.infer<typeof cardReconciliationResultSchema>

export type SkillPrompt = { name: string; content: string }
export type DomainSkillContext = {
  id: string
  slug: string
  name: string
  summary: string
  files: Record<string, string>
}
export type ReviewFeedback = {
  cardTitle: string
  signal: "like" | "dislike" | "favorite" | "unfavorite"
}
