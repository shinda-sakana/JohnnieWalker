import { z } from "zod"
import { completionRequestSchema } from "./completion"

const id = z.string().min(1).max(200)
const sequence = z.number().int().positive()

export const streamedCandidateSafetyCapCodePoints = 1_000
export const completionStreamAppendMaxUtf16Units = 1_000

export function splitCompletionAppendText(text: string): string[] {
  const chunks: string[] = []
  let chunk = ""
  let chunkUnits = 0
  for (const point of text) {
    if (chunkUnits + point.length > completionStreamAppendMaxUtf16Units) {
      if (chunk) chunks.push(chunk)
      chunk = point
      chunkUnits = point.length
    } else {
      chunk += point
      chunkUnits += point.length
    }
  }
  if (chunk) chunks.push(chunk)
  return chunks
}

export const completionStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("candidate-start"),
    candidateId: id,
    baseRevision: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("append"),
    candidateId: id,
    sequence,
    text: z.string().min(1).max(completionStreamAppendMaxUtf16Units),
  }),
  z.object({
    type: z.literal("fork"),
    candidateId: id,
    parentCandidateId: id,
    forkOffset: z.number().int().nonnegative(),
  }),
  z.object({ type: z.literal("terminal"), candidateId: id, sequence }),
  z.object({
    type: z.literal("candidate-error"),
    candidateId: id,
    message: z.string().min(1).max(1_000),
  }),
  z.object({
    type: z.literal("phase-complete"),
    terminalCount: z.number().int().nonnegative().max(10),
  }),
  z.object({
    type: z.literal("request-error"),
    message: z.string().min(1).max(1_000),
  }),
])

export const completionStreamEnvelopeSchema = z.object({
  sessionId: id,
  requestFamilyId: id,
  anchorFingerprint: z.string().min(1).max(500),
  pageContextVersion: z.number().int().nonnegative(),
  trieRevision: z.number().int().nonnegative(),
  phase: z.enum(["fast-seed", "branch-expand"]),
  event: completionStreamEventSchema,
})

export const completionFastContextSchema = z.object({
  pageTitle: z.string().max(500),
  sectionPath: z.array(z.string().max(500)).max(12),
  sectionSummary: z.string().max(2_000),
  caretBefore: z.string().max(4_000),
  caretAfter: z.string().max(2_000),
  recentEdits: z.array(z.string().max(500)).max(20),
})

export const completionStreamRequestSchema = completionRequestSchema.extend({
  sessionId: id,
  requestFamilyId: id,
  pageContextVersion: z.number().int().nonnegative(),
  trieRevision: z.number().int().nonnegative(),
  fastContext: completionFastContextSchema,
  pageContext: z.object({
    outline: z.array(z.array(z.string().max(500)).max(12)).max(500),
    nodes: z.array(z.object({ id, path: z.array(z.string().max(500)).max(12), text: z.string().max(8_000) })).max(500),
    recentEdits: z.array(z.object({ nodeId: id, text: z.string().max(500) })).max(20),
  }).optional(),
})

export type CompletionStreamEvent = z.infer<typeof completionStreamEventSchema>
export type CompletionStreamEnvelope = z.infer<typeof completionStreamEnvelopeSchema>
export type CompletionFastContext = z.infer<typeof completionFastContextSchema>
export type CompletionStreamRequest = z.infer<typeof completionStreamRequestSchema>

export const encodeCompletionEvent = (envelope: CompletionStreamEnvelope) =>
  `${JSON.stringify(completionStreamEnvelopeSchema.parse(envelope))}\n`

export function createNdjsonDecoder(
  onEvent: (envelope: CompletionStreamEnvelope) => void,
) {
  const decoder = new TextDecoder()
  let buffer = ""
  const consumeLines = () => {
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (!line.trim()) continue
      onEvent(completionStreamEnvelopeSchema.parse(JSON.parse(line)))
    }
    if (buffer.length > 65_536) throw new Error("Completion NDJSON buffer exceeded 64 KiB")
  }
  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true })
      consumeLines()
    },
    finish() {
      buffer += decoder.decode()
      consumeLines()
      if (buffer.trim()) throw new Error("Completion NDJSON stream ended with incomplete data")
    },
  }
}
