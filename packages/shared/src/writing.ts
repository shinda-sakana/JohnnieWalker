import { z } from "zod"
import { completionDocumentContextSchema } from "./completion-stream"

const idSchema = z.string().min(1).max(500)

export const writingTaskStatusSchema = z.enum([
  "preparing",
  "researching",
  "generating",
  "completed",
  "failed",
  "cancelled",
])

export const writingAnchorDescriptorSchema = z.object({
  anchorId: idSchema,
  hashId: idSchema,
  offset: z.number().int().nonnegative(),
  documentToken: idSchema,
  capturedAt: z.number().int().nonnegative(),
}).strict()

const writingSkillMatchSchema = z.object({
  skillId: idSchema,
  versionId: idSchema.optional(),
  name: z.string().min(1).max(500),
  snippets: z.array(z.string().max(2_000)).max(20),
}).strict()

export const writingResearchCallSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("search"),
    query: z.string().min(1).max(1_000),
    matches: z.array(writingSkillMatchSchema).max(50),
  }).strict(),
  z.object({
    type: z.literal("read"),
    skillId: idSchema,
    versionId: idSchema,
    files: z.array(z.string().min(1).max(1_000)).min(1).max(100),
  }).strict(),
  z.object({
    type: z.literal("finish"),
    reason: z.string().min(1).max(2_000),
  }).strict(),
])

export const writingResearchSourceSchema = z.object({
  skillId: idSchema,
  versionId: idSchema,
  name: z.string().min(1).max(500),
  files: z.array(z.string().min(1).max(1_000)).min(1).max(100),
}).strict()

export const writingResearchSchema = z.object({
  calls: z.array(writingResearchCallSchema).max(8),
  sources: z.array(writingResearchSourceSchema).max(5),
}).strict()

export const writingTaskCreateSchema = z.object({
  pageUrl: z.string().url(),
  pageTitle: z.string().max(500),
  originatingTabId: z.number().int().nonnegative(),
  requirement: z.string().trim().min(1).max(10_000),
  anchor: writingAnchorDescriptorSchema,
  documentContext: completionDocumentContextSchema,
}).strict()

const writingTaskBaseSchema = writingTaskCreateSchema.extend({
  id: idSchema,
  normalizedPageUrl: z.string().url(),
  status: writingTaskStatusSchema,
  research: writingResearchSchema,
  draft: z.string(),
  editedText: z.string(),
  insertable: z.boolean(),
  anchorConsumed: z.boolean(),
  error: z.string().max(4_000).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  completedAt: z.number().int().nonnegative().optional(),
}).strict()

export const writingTaskSchema = writingTaskBaseSchema.superRefine((task, context) => {
  if (task.insertable && task.status !== "completed") {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "insertable requires completed status",
      path: ["insertable"],
    })
  }
  if (task.insertable && task.anchorConsumed) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "insertable requires an unconsumed anchor",
      path: ["insertable"],
    })
  }
})

export const writingTaskEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), status: writingTaskStatusSchema }).strict(),
  z.object({ type: z.literal("research-call"), call: writingResearchCallSchema }).strict(),
  z.object({ type: z.literal("draft-append"), text: z.string().min(1).max(16_000) }).strict(),
  z.object({ type: z.literal("completed"), text: z.string() }).strict(),
  z.object({ type: z.literal("failed"), message: z.string().min(1).max(4_000) }).strict(),
  z.object({ type: z.literal("cancelled") }).strict(),
])

export const writingTaskStreamEnvelopeSchema = z.object({
  taskId: idSchema,
  sequence: z.number().int().positive(),
  event: writingTaskEventSchema,
}).strict()

export type WritingTaskStatus = z.infer<typeof writingTaskStatusSchema>
export type WritingAnchorDescriptor = z.infer<typeof writingAnchorDescriptorSchema>
export type WritingResearchCall = z.infer<typeof writingResearchCallSchema>
export type WritingResearchSource = z.infer<typeof writingResearchSourceSchema>
export type WritingResearch = z.infer<typeof writingResearchSchema>
export type WritingTaskCreate = z.infer<typeof writingTaskCreateSchema>
export type WritingTask = z.infer<typeof writingTaskSchema>
export type WritingTaskEvent = z.infer<typeof writingTaskEventSchema>
export type WritingTaskStreamEnvelope = z.infer<typeof writingTaskStreamEnvelopeSchema>

export const encodeWritingTaskEvent = (envelope: WritingTaskStreamEnvelope) =>
  `${JSON.stringify(writingTaskStreamEnvelopeSchema.parse(envelope))}\n`

export function createWritingTaskEventDecoder(
  onEvent: (envelope: WritingTaskStreamEnvelope) => void,
) {
  const decoder = new TextDecoder()
  let buffer = ""
  const consume = () => {
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (line.trim()) onEvent(writingTaskStreamEnvelopeSchema.parse(JSON.parse(line)))
    }
    if (buffer.length > 65_536) throw new Error("Writing task event buffer exceeded 64 KiB")
  }
  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true })
      consume()
    },
    finish() {
      buffer += decoder.decode()
      consume()
      if (buffer.trim()) throw new Error("Writing task event stream ended with incomplete data")
    },
  }
}
