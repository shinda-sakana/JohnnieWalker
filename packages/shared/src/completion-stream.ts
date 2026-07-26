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
    type: z.literal("preparation-status"),
    stage: z.enum(["document-structure", "knowledge-match", "completion-generation"]),
  }),
  z.object({
    type: z.literal("preparation-error"),
    stage: z.enum(["document-structure", "knowledge-match", "completion-generation"]),
    message: z.string().min(1).max(1_000),
    retryable: z.boolean(),
  }),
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

const liveTreeNodeSchema = z.object({
  id,
  parentId: id.optional(),
  childIds: z.array(id).max(1_000),
  domPath: z.array(z.number().int().nonnegative()).max(100),
  tag: z.string().min(1).max(100),
  role: z.string().max(200).optional(),
  attributes: z.record(z.string()),
  boundary: z.unknown().optional(),
  directText: z.string().max(12_000),
  stats: z.object({ childCount: z.number().int().nonnegative(), textChars: z.number().int().nonnegative() }).strict(),
}).strict()

const initialDisclosureSchema = z.object({
  treeId: id,
  version: z.number().int().positive(),
  nodes: z.array(liveTreeNodeSchema.extend({
    depth: z.number().int().nonnegative(),
    omittedChildCount: z.number().int().nonnegative().optional(),
  }).strict()).max(2_000),
}).strict()

const caretDisclosureSchema = z.object({
  treeId: id,
  version: z.number().int().positive(),
  activeNodeId: id,
  ancestors: z.array(liveTreeNodeSchema).max(100),
  active: liveTreeNodeSchema,
  precedingSiblings: z.array(liveTreeNodeSchema).max(20),
  followingSiblings: z.array(liveTreeNodeSchema).max(20),
  children: z.array(liveTreeNodeSchema).max(100),
  caret: z.object({ before: z.string().max(12_000), after: z.string().max(12_000) }).strict(),
}).strict()

export const semanticContextSignatureSchema = z.object({
  regionKey: z.string().min(1).max(1_000),
  digest: z.string().min(1).max(500),
  tokens: z.array(z.string().min(1).max(200)).max(500),
}).strict()

export const completionDocumentContextSchema = z.object({
  treeId: id,
  treeVersion: z.number().int().positive(),
  activeNodeId: id,
  initialDisclosure: initialDisclosureSchema,
  caretDisclosure: caretDisclosureSchema,
  semanticSignature: semanticContextSignatureSchema,
  recentEdits: z.array(z.object({ nodeId: id, text: z.string().max(2_000) }).strict()).max(20),
}).strict()

export const preparedKnowledgeSkillSchema = z.object({
  skillId: id,
  versionId: id,
  name: z.string().min(1).max(500),
  summary: z.string().max(2_000),
  files: z.record(z.string()),
}).strict()

export const completionStreamRequestSchema = completionRequestSchema.extend({
  sessionId: id,
  requestFamilyId: id,
  diagnosticRequestId: id,
  pageContextVersion: z.number().int().nonnegative(),
  trieRevision: z.number().int().nonnegative(),
  documentContext: completionDocumentContextSchema,
}).strict()

export type CompletionStreamEvent = z.infer<typeof completionStreamEventSchema>
export type CompletionStreamEnvelope = z.infer<typeof completionStreamEnvelopeSchema>
export type CompletionFastContext = z.infer<typeof completionFastContextSchema>
export type SemanticContextSignature = z.infer<typeof semanticContextSignatureSchema>
export type CompletionDocumentContext = z.infer<typeof completionDocumentContextSchema>
export type PreparedKnowledgeSkill = z.infer<typeof preparedKnowledgeSkillSchema>
export type PreparedCompletionContext = {
  document: CompletionDocumentContext
  terms: string[]
  knowledgeSkills: PreparedKnowledgeSkill[]
}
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
