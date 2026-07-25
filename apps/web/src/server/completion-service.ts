import type { DistillDatabase, KnowledgeCandidate } from "@browser-distill/db"
import {
  buildCompletionPrompt,
  completionCandidatesSchema,
  completionRequestSchema,
  completionResponseSchema,
  type CompletionCandidateBatch,
  type CompletionRequest,
  type CompletionResponse,
} from "@browser-distill/shared"

export type CompletionModel = {
  embeddingModel?: string
  embedMany?(values: string[]): Promise<number[][]>
  retrievalTerms?(text: string): Promise<string[]>
  complete(prompt: string): Promise<CompletionCandidateBatch>
}

export function createCompletionService(deps: {
  db: DistillDatabase
  model: CompletionModel
  topK?: number
}) {
  const topK = deps.topK ?? 8

  async function retrieve(query: string): Promise<KnowledgeCandidate[]> {
    if (deps.model.embeddingModel && deps.model.embedMany) {
      const [vector] = await deps.model.embedMany([query])
      if (!vector) throw new Error("Completion query embedding is missing")
      return deps.db.knowledgeRetriever.findSimilarKnowledge(vector, {
        model: deps.model.embeddingModel,
        topK,
      })
    }
    if (!deps.model.retrievalTerms)
      throw new Error("The configured model does not support completion retrieval")
    const terms = await deps.model.retrievalTerms(query)
    return deps.db.findKnowledgeByKeywords(terms, { topK })
  }

  return {
    async complete(raw: CompletionRequest): Promise<CompletionResponse> {
      const input = completionRequestSchema.parse(raw)
      const query = [input.before.slice(-6_000), input.committedText, input.after.slice(0, 2_000)]
        .filter(Boolean)
        .join("\n")
      const sources = await retrieve(query)
      const knowledge = sources.map(({ skillId, versionId, path, text }) => ({
        skillId,
        skillVersionId: versionId,
        path,
        text,
      }))
      const generated = completionCandidatesSchema.parse(
        await deps.model.complete(buildCompletionPrompt(input, knowledge)),
      )
      return completionResponseSchema.parse({
        candidates: [...new Set(generated.candidates.map(value => value.trim()))],
        knowledgeUsed: sources.length > 0,
        sources: sources.map(({ skillId, versionId, path }) => ({
          skillId,
          skillVersionId: versionId,
          path,
        })),
        anchorFingerprint: input.anchorFingerprint,
        revision: input.revision,
      })
    },
  }
}
