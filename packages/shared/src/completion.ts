import { z } from "zod"

const unicodeLength = (value: string) => Array.from(value).length
const continuationSchema = z
  .string()
  .trim()
  .refine(value => unicodeLength(value) >= 50 && unicodeLength(value) <= 100, {
    message: "Continuation must contain 50 to 100 Unicode code points",
  })
  .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), {
    message: "Continuation contains unsupported control characters",
  })

export const completionRequestSchema = z.object({
  pageUrl: z.string().url(),
  pageTitle: z.string().max(500),
  before: z.string().max(12_000),
  after: z.string().max(12_000),
  blocks: z.array(z.string().max(4_000)).max(5),
  committedText: z.string().max(10_000),
  anchorFingerprint: z.string().min(1).max(500),
  revision: z.number().int().nonnegative(),
})

export const completionCandidatesSchema = z.object({
  candidates: z.array(continuationSchema).min(5).max(10),
})

export const completionKnowledgeSourceSchema = z.object({
  skillId: z.string().min(1),
  skillVersionId: z.string().min(1),
  path: z.string().min(1),
  text: z.string().min(1).max(12_000),
})

export const completionResponseSchema = completionCandidatesSchema
  .extend({
    knowledgeUsed: z.boolean(),
    sources: z.array(completionKnowledgeSourceSchema.omit({ text: true })).max(10),
    anchorFingerprint: z.string().min(1).max(500),
    revision: z.number().int().nonnegative(),
  })
  .superRefine((value, context) => {
    if (new Set(value.candidates).size !== value.candidates.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Candidates must be unique",
        path: ["candidates"],
      })
  })

export type CompletionRequest = z.infer<typeof completionRequestSchema>
export type CompletionCandidateBatch = z.infer<typeof completionCandidatesSchema>
export type CompletionResponse = z.infer<typeof completionResponseSchema>
export type CompletionKnowledgeSource = z.infer<typeof completionKnowledgeSourceSchema>
